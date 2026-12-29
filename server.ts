import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { detectRestrictedContactInfo } from './src/lib/contactGuard.ts';
import { resolveCategoryImageUrl } from './src/lib/categoryImages.ts';

import { db } from './src/db/index.ts';
import {
  platformSettings,
  countries,
  regions,
  cities,
  areas,
  collectionCentres,
  deliveryPoints,
  deliveryPricingRules,
  users,
  adminAccounts,
  customerProfiles,
  traderProfiles,
  traderFollows,
  categories,
  products,
  liveSessions,
  voiceRequests,
  voiceSessions,
  voiceUsageRecords,
  liveParticipants,
  liveMessages,
  purchaseRequests,
  parentOrders,
  traderSubOrders,
  orderItems,
  orderStatusEvents,
  payments,
  ledgerEntries,
  traderSettlements,
  referralRewards,
  inspectionRecords,
  vehicles,
  drivers,
  dispatchBatches,
  deliveryJobs,
  gpsEvents,
  proofOfDelivery,
  reviews,
  disputes,
  notifications,
  auditEvents,
  verificationCodes,
  productReports,
} from './src/db/schema.ts';
import {
  requireAuth,
  requireRoles,
  resolveActorFromRequest,
  loadActorByUserId,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  hashPassword,
  verifyPassword,
  hashPin,
  verifyPin,
  isAllowedOriginHeader,
  createRateLimiter,
  checkInMemoryAttemptLimit,
  recordInMemoryFailure,
  clearInMemoryFailures,
  generateCustomerMarketId,
  generateTraderMarketId,
  generateTraderPickupTag,
  generateReferralCode,
  generateFacilityCode,
  generateRef,
  logAuditEvent,
  type AuthRequest,
} from './src/server/security.ts';
import {
  initiatePaymentWithProvider,
  isValidPublicEmail,
  verifyTransactionWithPaystack,
  verifyPaystackWebhookSignature,
  getPaystackStatus,
  getLiveVideoProviderStatus,
  createLiveKitRoomToken,
  syncLiveKitModeration,
  assignBestDeliveryPoint,
  assignBestCollectionCentre,
  resolveLocationSnapshotNames,
  calculateDeliveryFee,
  calculateProratedSubscription,
  normalizeWhatsAppNumber,
  getWhatsAppOtpProviderStatus,
  sendOtpViaInfobip,
  sendWhatsAppOtpViaMessageCentral,
  sendWhatsAppOtpViaMessageCentralNow,
  verifyWhatsAppOtpViaMessageCentral,
  sendWhatsAppOtpViaNovu,
  type PaystackChannel,
} from './src/server/providers.ts';
import { attachLiveWebSocketServer, broadcastToRoom, sendToUserInRoom } from './src/server/ws.ts';
import { seedStarterMarketplaceData } from './src/server/seed.ts';
import { registerRegionalCashRoutes, getTraderWalletBalance } from './src/server/regionalCashRoutes.ts';
import { registerGhanaGpsRoutes } from './src/server/ghanaGpsRoutes.ts';
import { isValidGhanaPostGps, isWithinGhanaBounds, normalizeGhanaPostGps } from './src/lib/ghanaGps.ts';
import {
  ensureRuntimeSchema,
  loadPlatformSettingsSafe,
  loadApprovedTradersSafe,
  loadTraderByIdSafe,
  loadTraderByUserIdSafe,
  loadAllTradersSafe,
  loadUsersForAdminSafe,
  loadParentOrdersSafe,
  insertTraderProfileSafe,
  loadActiveLiveSessionsSafe,
  loadLiveSessionsByTraderSafe,
  loadAllLiveSessionsByTraderSafe,
  loadLiveSessionByIdSafe,
  insertLiveSessionSafe,
  updateLiveSessionSafe,
  hasLiveSessionColumnSafe,
  isMissingTableOrColumnError,
} from './src/db/ensureSchema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  computeTraderSubscriptionState,
  maybeSendMonthlyTraderReminder,
  activateTraderSubscriptionCycle,
  getEffectiveDailyRate,
  getEffectiveBillingMode,
  getEffectiveWeeklyRate,
  getEffectiveDailyStreamingHours,
  getTraderStreamingUsageToday,
  loadSponsorAds,
  isSafeHttpOrRelativeUrl,
} from './src/server/subscriptions.ts';
import {
  POLITE_VOICE_REMINDER_TEXT,
  encryptStreamSecret,
  decryptStreamSecret,
  getCloudflareStreamStatus,
  createCloudflareLiveInput,
  deleteCloudflareLiveInput,
  buildCustomerCloudflareUrls,
  getHybridStreamingStatus,
  createLiveKitVoiceToken,
  updateLiveKitVoiceParticipant,
  enforcePrivateVoiceIsolation,
  startLiveKitEgressToCloudflare,
  stopLiveKitEgress,
  computeTraderVoiceEntitlement,
  getEffectiveTraderStreamingHours,
  recomputeVoiceQueue,
  getMonthKey,
  finalizeVoiceSessionRecord,
  recordBroadcastCostSnapshot,
} from './src/server/streaming.ts';

const app = express();
app.set('trust proxy', 1);
const PORT = 3000;

app.use(
  express.json({
    limit: '2mb',
    verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  }),
);

// Standard browser security headers (intentionally omits X-Frame-Options to preserve iframe preview support)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  const proto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || (typeof proto === 'string' && proto.split(',')[0].trim() === 'https');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Same-origin protection for cookie-authenticated state-changing API routes
app.use('/api', (req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (req.path.startsWith('/webhooks/')) {
    next();
    return;
  }
  // Credential-establishing auth routes authenticate via password, OTP, or ID token — never ambient session cookies.
  // Exempting them prevents stale cookies or proxy Host mismatches from locking users out of sign-in/registration.
  const publicAuthPaths = new Set([
    '/auth/login',
    '/auth/admin/login',
    '/auth/ops/login',
    '/auth/admin/bootstrap',
    '/auth/register/customer',
    '/auth/register/trader',
    '/auth/google-sync',
    '/auth/whatsapp/login-send',
    '/auth/whatsapp/login-verify',
    '/auth/forgot-password/send',
    '/auth/forgot-password/verify',
    '/auth/forgot-password/request-help',
    '/auth/admin/recover-password',
  ]);
  if (publicAuthPaths.has(req.path)) {
    next();
    return;
  }
  // Requests authenticated via explicit Bearer header are not vulnerable to ambient cookie CSRF
  if (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')) {
    next();
    return;
  }
  const hasSessionCookie = typeof req.headers.cookie === 'string' && req.headers.cookie.includes('dwadie_session=');
  if (!hasSessionCookie) {
    next();
    return;
  }
  const expectedHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (!isAllowedOriginHeader(req.headers.origin, expectedHost)) {
    res.status(403).json({ error: 'Request origin is not allowed.' });
    return;
  }
  next();
});

// Targeted rate limiting for authentication, OTP, registration, and payment initiation routes
const authLoginLimiter = createRateLimiter({
  keyPrefix: 'auth_login',
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
});
const authRegisterLimiter = createRateLimiter({
  keyPrefix: 'auth_register',
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many registration attempts. Please wait a few minutes and try again.',
});
const otpSendLimiter = createRateLimiter({
  keyPrefix: 'otp_send',
  windowMs: 10 * 60 * 1000,
  max: 8,
  message: 'Too many verification code requests. Please wait a few minutes before requesting another code.',
});
const otpVerifyLimiter = createRateLimiter({
  keyPrefix: 'otp_verify',
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many verification attempts. Please wait a few minutes and try again.',
});
const paymentInitLimiter = createRateLimiter({
  keyPrefix: 'payment_init',
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many payment requests. Please wait a moment and try again.',
});
const adminRecoveryLimiter = createRateLimiter({
  keyPrefix: 'admin_recovery',
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many recovery attempts. Please wait 15 minutes and try again.',
});

app.use(['/api/auth/login', '/api/auth/admin/login', '/api/auth/ops/login', '/api/auth/admin/bootstrap'], authLoginLimiter);
app.use(['/api/auth/register/customer', '/api/auth/register/trader'], authRegisterLimiter);
app.use(['/api/auth/whatsapp/send-code', '/api/auth/whatsapp/login-send', '/api/auth/forgot-password/send', '/api/auth/forgot-password/request-help'], otpSendLimiter);
app.use(['/api/auth/whatsapp/verify-code', '/api/auth/whatsapp/login-verify', '/api/auth/forgot-password/verify'], otpVerifyLimiter);
app.use(['/api/auth/admin/recover-password'], adminRecoveryLimiter);
app.use(['/api/payments/customer-activation', '/api/trader/premium-live/subscribe', '/api/trader/subscription/paystack', '/api/customer/wallet/deposit'], paymentInitLimiter);

// Helper: safe error responder with Drizzle cause unwrapping
function handleRouteError(res: express.Response, err: unknown, fallback = 'Request failed.'): void {
  const code = extractSafeDbErrorCode(err);
  console.error(`${fallback} (code=${code})`, err);
  if (err instanceof z.ZodError) {
    const firstIssue = err.issues[0];
    const fieldName = firstIssue?.path?.length ? String(firstIssue.path[0]) : '';
    const detailMsg = firstIssue?.message
      ? fieldName
        ? `${fieldName}: ${firstIssue.message}`
        : firstIssue.message
      : 'Please check your entries and try again.';
    res.status(400).json({ error: `Invalid input (${detailMsg})`, details: err.flatten() });
    return;
  }
  if (code === '23505') {
    res.status(409).json({ error: 'An account or record with those details already exists. Please try again.' });
    return;
  }
  if (code === '23503') {
    res.status(400).json({ error: 'One of the selected options is invalid. Please refresh and try again.' });
    return;
  }
  if (code === '22P02') {
    res.status(400).json({ error: 'Invalid input format. Please check your entries and try again.' });
    return;
  }
  if (code === '42703') {
    const causeMsg = (err as { cause?: { message?: string }; message?: string })?.cause?.message
      || (err as { message?: string })?.message
      || '';
    const colMatch = causeMsg.match(/column\s+["']?([a-z0-9_.]+)["']?\s+(?:of relation\s+["']?([a-z0-9_.]+)["']?\s+)?does not exist/i);
    const missingHint = colMatch
      ? colMatch[2]
        ? ` [${colMatch[2]}.${colMatch[1]}]`
        : ` [${colMatch[1]}]`
      : '';
    console.error('Database column mismatch (42703) — triggering runtime schema sync:', causeMsg);
    void ensureRuntimeSchema({ force: true });
    res.status(503).json({ error: `${fallback} Missing database column${missingHint}. Please republish/update the database schema and try again. (42703)` });
    return;
  }
  res.status(500).json({ error: `${fallback} (${code})` });
}

// Wake up the Cloud SQL proxy cleanly after idle periods before running mutations
async function ensureDbReady(): Promise<void> {
  const retryDelaysMs = [500, 1000, 2000, 3000, 3500];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      await db.execute(sql`SELECT 1`);
      return;
    } catch (err) {
      lastErr = err;
      const code = extractSafeDbErrorCode(err);
      if (attempt < retryDelaysMs.length) {
        console.warn(`DB wake-up retry ${attempt + 1} (code=${code}) in ${retryDelaysMs[attempt]}ms`);
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
      }
    }
  }
  throw lastErr;
}

// Helper: load settings (resilient against pending platform_settings column migrations)
async function getSettings() {
  const row = await loadPlatformSettingsSafe({ createIfMissing: true });
  if (!row) {
    throw new Error('Platform settings could not be loaded.');
  }
  return row;
}

const WALLET_LEDGER_CATEGORIES = [
  'CUSTOMER_WALLET_TOPUP',
  'CUSTOMER_WALLET_SPEND',
  'CUSTOMER_WALLET_REFUND',
  'REFERRAL_REWARD',
] as const;

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'execute'>;

// Single-source-of-truth balance computed atomically from append-only ledger_entries
async function getCustomerWalletBalance(customerId: string, executor: DbExecutor = db): Promise<number> {
  const rows = await executor
    .select({
      balance: sql<string>`COALESCE(SUM(CASE WHEN ${ledgerEntries.direction} = 'CREDIT' THEN ${ledgerEntries.amount}::numeric ELSE -${ledgerEntries.amount}::numeric END), 0)::text`,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.customerId, customerId),
        inArray(ledgerEntries.category, [...WALLET_LEDGER_CATEGORIES]),
      ),
    );
  const val = Number(rows[0]?.balance ?? '0');
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

// Shared post-payment effects for BOTH Paystack webhook and Wallet Balance order checkout
async function applyPaidParentOrderEffects(params: {
  executor: DbExecutor;
  parentOrderId: string;
  settings: Awaited<ReturnType<typeof getSettings>>;
  paymentMethodLabel: string;
  actingUserId?: string | null;
  actingRole: string;
}): Promise<void> {
  const { executor, parentOrderId, settings, paymentMethodLabel, actingUserId, actingRole } = params;
  const [ord] = await executor
    .select()
    .from(parentOrders)
    .where(eq(parentOrders.id, parentOrderId))
    .limit(1);
  if (!ord) return;

  await executor
    .update(parentOrders)
    .set({ paymentStatus: 'CONFIRMED', status: 'AWAITING_TRADER_DELIVERY', updatedAt: new Date() })
    .where(eq(parentOrders.id, ord.id));

  if (Number(ord.activationFeeAmount) > 0) {
    await executor
      .update(customerProfiles)
      .set({ isActivated: true, activationPaidAt: new Date(), updatedAt: new Date() })
      .where(eq(customerProfiles.id, ord.customerId));
  }

  // Charge Head Admin's configured trader encounter fee (default GH₵ 2.00) ONLY after successful product payment
  const encounterFee = Number(settings.traderOrderFee);
  const relatedSubs = await executor
    .select()
    .from(traderSubOrders)
    .where(eq(traderSubOrders.parentOrderId, ord.id));

  for (const sub of relatedSubs) {
    const netAfterFee = Math.max(0, Number(sub.grossAmount) - encounterFee);
    await executor
      .update(traderSubOrders)
      .set({
        platformOrderFee: encounterFee.toFixed(2),
        netTraderEarnings: netAfterFee.toFixed(2),
        status: 'AWAITING_TRADER_DELIVERY',
        earningsStatus: 'AWAITING_TRADER_DELIVERY',
        updatedAt: new Date(),
      })
      .where(eq(traderSubOrders.id, sub.id));

    await executor.insert(ledgerEntries).values({
      entryRef: await generateRef('LDG'),
      category: 'PLATFORM_FEE',
      direction: 'DEBIT',
      amount: encounterFee.toFixed(2),
      currencyCode: settings.currencyCode,
      parentOrderId: ord.id,
      subOrderId: sub.id,
      traderId: sub.traderId,
      customerId: ord.customerId,
      description: `Trader customer-encounter fee (${settings.currencySymbol}${encounterFee.toFixed(2)}) charged after successful ${paymentMethodLabel} payment for ${sub.subOrderRef}.`,
    });

    await executor.insert(orderStatusEvents).values({
      parentOrderId: ord.id,
      subOrderId: sub.id,
      customerMarketId: ord.customerMarketId,
      traderMarketId: sub.traderMarketId,
      actingUserId: actingUserId ?? null,
      actingRole,
      previousStatus: sub.status,
      newStatus: 'AWAITING_TRADER_DELIVERY',
      facilityCode: sub.snapshotCollectionCode,
      notes: `Payment confirmed (${paymentMethodLabel}). Encounter fee ${settings.currencySymbol}${encounterFee.toFixed(2)} recorded. Net trader payout after collection confirmation: ${settings.currencySymbol}${netAfterFee.toFixed(2)}.`,
    });

    const [traderRow] = await executor
      .select({ userId: traderProfiles.userId })
      .from(traderProfiles)
      .where(eq(traderProfiles.id, sub.traderId))
      .limit(1);
    if (traderRow) {
      await executor.insert(notifications).values({
        userId: traderRow.userId,
        title: `Order Paid: ${sub.subOrderRef}`,
        message: `Customer ${ord.customerMarketId} paid via ${paymentMethodLabel}. Deliver goods to ${sub.snapshotCollectionName || 'assigned collection centre'} for inspection and physical settlement of ${settings.currencySymbol}${netAfterFee.toFixed(2)}.`,
        linkPath: '/trader',
      });
    }
  }
}

// Helper: safe Paystack callback URL derived from server config or validated request host (never user-supplied)
function getPaystackCallbackUrl(req: express.Request): string {
  const configured = (process.env['APP_URL'] || '').trim();
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return `${configured.replace(/\/+$/, '')}/payment/callback`;
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : req.protocol === 'http' ? 'http' : 'https';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}/payment/callback`;
}

// Helper: parse requested Paystack channels against strict allowlist
const PAYSTACK_CHANNELS_SCHEMA = z
  .array(z.enum(['mobile_money', 'card']))
  .min(1)
  .max(2)
  .optional();

function normalizeChannels(input?: PaystackChannel[]): PaystackChannel[] {
  if (!input || input.length === 0) return ['mobile_money', 'card'];
  return Array.from(new Set(input));
}

// Shared atomic, idempotent payment confirmation for BOTH Paystack webhook and live verify endpoint
async function confirmVerifiedPayment(params: {
  reference: string;
  amountSubunits?: number;
  currency?: string;
  providerTransactionId?: string | null;
  channel?: string | null;
  gatewayResponse?: string | null;
  actingUserId?: string | null;
  actingRole?: string;
}): Promise<{
  ok: boolean;
  alreadyConfirmed?: boolean;
  reason?: 'NOT_FOUND' | 'AMOUNT_MISMATCH' | 'CURRENCY_MISMATCH' | 'ORDER_ALREADY_PAID';
  payment?: typeof payments.$inferSelect;
  walletBalance?: string;
  purpose?: string;
  parentOrderId?: string | null;
}> {
  const settings = await getSettings();

  const txResult = await db.transaction(async (tx) => {
    const [pay] = await tx
      .select()
      .from(payments)
      .where(eq(payments.paymentRef, params.reference))
      .for('update')
      .limit(1);

    if (!pay) return { ok: false as const, reason: 'NOT_FOUND' as const };
    if (pay.status === 'CONFIRMED') {
      let walletBalance: string | undefined;
      if (pay.purpose === 'WALLET_TOPUP' || pay.purpose === 'CUSTOMER_ACTIVATION') {
        const [cp] = await tx
          .select({ id: customerProfiles.id })
          .from(customerProfiles)
          .where(eq(customerProfiles.userId, pay.userId))
          .limit(1);
        if (cp) walletBalance = (await getCustomerWalletBalance(cp.id, tx)).toFixed(2);
      }
      return {
        ok: true as const,
        alreadyConfirmed: true,
        payment: pay,
        purpose: pay.purpose,
        parentOrderId: pay.parentOrderId,
        walletBalance,
      };
    }

    // Strict server-side integrity check: exact currency & subunit amount must match our DB record
    if (params.currency && params.currency.toUpperCase() !== pay.currencyCode.toUpperCase()) {
      await tx
        .update(payments)
        .set({
          rawStatusNote: `Currency mismatch from gateway (${params.currency} vs expected ${pay.currencyCode}). Refused auto-credit.`,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pay.id));
      return { ok: false as const, reason: 'CURRENCY_MISMATCH' as const, payment: pay };
    }

    const expectedSubunits = Math.round(Number(pay.amount) * 100);
    if (typeof params.amountSubunits === 'number' && params.amountSubunits !== expectedSubunits) {
      await tx
        .update(payments)
        .set({
          rawStatusNote: `Amount mismatch from gateway (${params.amountSubunits} vs expected ${expectedSubunits}). Refused auto-credit.`,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pay.id));
      return { ok: false as const, reason: 'AMOUNT_MISMATCH' as const, payment: pay };
    }

    const channelLabel = params.channel ? params.channel.replace(/_/g, ' ').toUpperCase() : 'ONLINE';
    const note = `Confirmed via Paystack (${channelLabel})${params.gatewayResponse ? ` — ${params.gatewayResponse}` : ''}.`;

    const [updatedPay] = await tx
      .update(payments)
      .set({
        status: 'CONFIRMED',
        providerTransactionId: params.providerTransactionId ?? pay.providerTransactionId,
        rawStatusNote: note,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, pay.id))
      .returning();

    let walletBalance: string | undefined;

    if (pay.purpose === 'CUSTOMER_ACTIVATION') {
      const [cp] = await tx
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, pay.userId))
        .for('update')
        .limit(1);
      if (cp) {
        if (!cp.isActivated) {
          await tx
            .update(customerProfiles)
            .set({ isActivated: true, activationPaidAt: new Date(), updatedAt: new Date() })
            .where(eq(customerProfiles.id, cp.id));
          await tx.insert(ledgerEntries).values({
            entryRef: await generateRef('LDG'),
            category: 'CUSTOMER_PAYMENT',
            direction: 'CREDIT',
            amount: pay.amount,
            currencyCode: pay.currencyCode,
            customerId: cp.id,
            description: `One-time customer activation fee confirmed via Paystack (${channelLabel}) — ${pay.paymentRef}.`,
          });
          await tx.insert(notifications).values({
            userId: pay.userId,
            title: 'Account Activated',
            message: `Your one-time ${settings.currencySymbol}${Number(pay.amount).toFixed(2)} activation via Paystack (${channelLabel}) is confirmed. You can now join live market rooms and talk to traders.`,
            linkPath: '/',
          });
          if (cp.referredByCustomerId) {
            await tx
              .update(referralRewards)
              .set({ status: 'APPROVED', qualifyingPaymentId: pay.id, updatedAt: new Date() })
              .where(
                and(
                  eq(referralRewards.referredUserId, pay.userId),
                  eq(referralRewards.programType, 'CUSTOMER'),
                  eq(referralRewards.status, 'PENDING'),
                ),
              );
          }
        }
        walletBalance = (await getCustomerWalletBalance(cp.id, tx)).toFixed(2);
      }
    }

    if (pay.purpose === 'WALLET_TOPUP') {
      const [cp] = await tx
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, pay.userId))
        .for('update')
        .limit(1);
      if (cp) {
        await tx.insert(ledgerEntries).values({
          entryRef: await generateRef('LDG'),
          category: 'CUSTOMER_WALLET_TOPUP',
          direction: 'CREDIT',
          amount: pay.amount,
          currencyCode: pay.currencyCode,
          customerId: cp.id,
          description: `Online wallet funding confirmed via Paystack (${channelLabel}) — ${pay.paymentRef}.`,
        });
        const newBal = await getCustomerWalletBalance(cp.id, tx);
        walletBalance = newBal.toFixed(2);
        await tx.insert(notifications).values({
          userId: pay.userId,
          title: 'Balance Funded',
          message: `${settings.currencySymbol}${Number(pay.amount).toFixed(2)} credited via Paystack (${channelLabel}). New balance: ${settings.currencySymbol}${walletBalance}.`,
          linkPath: '/wallet',
        });
      }
    }

    if (pay.purpose === 'TRADER_SUBSCRIPTION') {
      const [tp] = await tx
        .select({ id: traderProfiles.id })
        .from(traderProfiles)
        .where(eq(traderProfiles.userId, pay.userId))
        .limit(1);
      if (tp) {
        await activateTraderSubscriptionCycle({
          executor: tx,
          traderId: tp.id,
          settings,
          amount: pay.amount,
          paymentRef: pay.paymentRef,
          methodLabel: `PAYSTACK_${channelLabel.replace(/\s+/g, '_')}`,
          actingUserId: params.actingUserId ?? pay.userId,
          actingRole: params.actingRole ?? 'TRADER',
          skipAudit: true,
        });
      }
    }

    if (pay.purpose === 'PREMIUM_LIVE_SUBSCRIPTION') {
      const [tp] = await tx
        .select()
        .from(traderProfiles)
        .where(eq(traderProfiles.userId, pay.userId))
        .limit(1);
      if (tp) {
        const subDays = Math.max(1, Number(settings.premiumSubscriptionDays ?? 30));
        const premHours = Math.max(1, Number(settings.premiumStreamingHours ?? 6));
        const now = new Date();
        const premBase =
          tp.premiumLiveExpiresAt && new Date(tp.premiumLiveExpiresAt).getTime() > now.getTime()
            ? new Date(tp.premiumLiveExpiresAt)
            : now;
        const nextExpiry = new Date(premBase.getTime() + subDays * 86_400_000);
        const currentSubExpiry = tp.subscriptionRenewsAt ? new Date(tp.subscriptionRenewsAt) : null;
        const nextSubExpiry =
          currentSubExpiry && currentSubExpiry.getTime() > nextExpiry.getTime()
            ? currentSubExpiry
            : nextExpiry;
        await tx
          .update(traderProfiles)
          .set({
            subscriptionStatus: 'ACTIVE',
            subscriptionRenewsAt: nextSubExpiry,
            premiumLiveEnabled: true,
            premiumLiveSuspended: false,
            premiumLiveExpiresAt: nextExpiry,
            updatedAt: now,
          })
          .where(eq(traderProfiles.id, tp.id));
        await tx.insert(ledgerEntries).values({
          entryRef: await generateRef('LDG'),
          category: 'PLATFORM_FEE',
          direction: 'CREDIT',
          amount: Number(pay.amount).toFixed(2),
          currencyCode: settings.currencyCode,
          traderId: tp.id,
          description: `Premium Trader Live (${subDays} day${subDays === 1 ? '' : 's'}, ${premHours}h/day streaming, PAYSTACK_${channelLabel.replace(/\s+/g, '_')}) — ${pay.paymentRef}. Active through ${nextExpiry.toLocaleString()}.`,
        });
        await tx.insert(notifications).values({
          userId: pay.userId,
          title: 'Premium Trader Live & Streaming Active',
          message: `Your Premium Trader Live plan is active until ${nextExpiry.toLocaleDateString()} with up to ${premHours} hrs/day live streaming and expanded voice capacity.`,
          linkPath: '/trader?tab=live',
        });
      }
    }

    if (pay.parentOrderId) {
      const [ord] = await tx
        .select()
        .from(parentOrders)
        .where(eq(parentOrders.id, pay.parentOrderId))
        .for('update')
        .limit(1);
      if (ord && ord.paymentStatus !== 'CONFIRMED') {
        await applyPaidParentOrderEffects({
          executor: tx,
          parentOrderId: pay.parentOrderId,
          settings,
          paymentMethodLabel: `PAYSTACK_${channelLabel.replace(/\s+/g, '_')}`,
          actingUserId: params.actingUserId ?? pay.userId,
          actingRole: params.actingRole ?? 'CUSTOMER',
        });
      } else if (ord && ord.paymentStatus === 'CONFIRMED') {
        // Order was already paid (e.g., via wallet right before webhook arrived) — flag duplicate payment for refund
        await tx
          .update(payments)
          .set({
            status: 'REFUND_PENDING',
            rawStatusNote: `Duplicate payment received after order ${ord.orderRef} was already settled. Flagged for Head Admin refund review.`,
            updatedAt: new Date(),
          })
          .where(eq(payments.id, pay.id));
        return {
          ok: false as const,
          reason: 'ORDER_ALREADY_PAID' as const,
          payment: updatedPay,
          purpose: pay.purpose,
          parentOrderId: pay.parentOrderId,
        };
      }
    }

    return {
      ok: true as const,
      alreadyConfirmed: false,
      payment: updatedPay,
      purpose: pay.purpose,
      parentOrderId: pay.parentOrderId,
      walletBalance,
    };
  });

  if (txResult.ok && !txResult.alreadyConfirmed && txResult.payment) {
    await logAuditEvent({
      actorUserId: params.actingUserId ?? txResult.payment.userId,
      actorRole: params.actingRole ?? 'CUSTOMER',
      action:
        txResult.purpose === 'WALLET_TOPUP'
          ? 'WALLET_TOPUP_CONFIRMED'
          : txResult.purpose === 'CUSTOMER_ACTIVATION'
            ? 'CUSTOMER_ACTIVATED_PAYSTACK'
            : txResult.purpose === 'TRADER_SUBSCRIPTION'
              ? 'TRADER_DAILY_PASS_PAID_PAYSTACK'
              : txResult.purpose === 'PREMIUM_LIVE_SUBSCRIPTION'
                ? 'PREMIUM_LIVE_PAID_PAYSTACK'
                : 'ORDER_PAID_PAYSTACK',
      entityType: 'payments',
      entityId: txResult.payment.paymentRef,
      newValue: {
        amount: txResult.payment.amount,
        currency: txResult.payment.currencyCode,
        provider: 'PAYSTACK_GH',
        channel: params.channel ?? 'online',
        transactionId: params.providerTransactionId ?? null,
      },
    });
  } else if (!txResult.ok && txResult.reason && txResult.reason !== 'NOT_FOUND') {
    await logAuditEvent({
      actorUserId: params.actingUserId ?? null,
      actorRole: params.actingRole ?? 'SYSTEM',
      action: `PAYMENT_${txResult.reason}`,
      entityType: 'payments',
      entityId: params.reference,
      newValue: {
        reason: txResult.reason,
        gatewayAmountSubunits: params.amountSubunits ?? null,
        gatewayCurrency: params.currency ?? null,
      },
    });
  }

  return txResult;
}

interface CustomerCareContactPayload {
  whatsapp: string;
  phone: string;
  email: string;
  officeAddress: string;
  officeHours: string;
  updatedAt: string | null;
  updatedByEmail?: string | null;
}

async function getCustomerCareContact(): Promise<CustomerCareContactPayload> {
  const [latest] = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.entityType, 'customer_care_contact'))
    .orderBy(desc(auditEvents.createdAt))
    .limit(1);

  if (!latest) {
    return {
      whatsapp: '',
      phone: '',
      email: '',
      officeAddress: '',
      officeHours: '',
      updatedAt: null,
      updatedByEmail: null,
    };
  }

  const nv = (latest.newValue || {}) as Record<string, unknown>;
  return {
    whatsapp: typeof nv.whatsapp === 'string' ? nv.whatsapp : '',
    phone: typeof nv.phone === 'string' ? nv.phone : '',
    email: typeof nv.email === 'string' ? nv.email : '',
    officeAddress: typeof nv.officeAddress === 'string' ? nv.officeAddress : '',
    officeHours: typeof nv.officeHours === 'string' ? nv.officeHours : '',
    updatedAt: latest.createdAt ? new Date(latest.createdAt).toISOString() : null,
    updatedByEmail: latest.actorEmail || null,
  };
}

// ── Public Platform Settings & Dynamic Locations ─────────────────────────────
app.get('/api/settings/public', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [settings, customerCare] = await Promise.all([
      getSettings(),
      getCustomerCareContact(),
    ]);
    const video = getLiveVideoProviderStatus();
    const paystack = getPaystackStatus();
    res.json({
      settings: {
        ...settings,
        otpVerificationRequired: Boolean(settings.smsOtpEnabled || settings.whatsappOtpEnabled),
        customerActivationFeeEnabled: Boolean(settings.customerActivationFeeEnabled),
        customerCare,
      },
      providers: {
        video,
        payments: paystack,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load settings.');
  }
});

app.get('/api/support/contact', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const customerCare = await getCustomerCareContact();
    res.json({ customerCare });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load customer care contact details.');
  }
});

app.get('/api/admin/customer-care', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const [customerCare, historyRows] = await Promise.all([
      getCustomerCareContact(),
      db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityType, 'customer_care_contact'))
        .orderBy(desc(auditEvents.createdAt))
        .limit(10),
    ]);
    res.json({
      customerCare,
      history: historyRows.map((row) => ({
        id: row.id,
        updatedAt: row.createdAt,
        updatedByEmail: row.actorEmail || 'Head Admin',
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load customer care contact settings.');
  }
});

app.put('/api/admin/customer-care', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const phonePattern = /^[+0-9\s\-()]*$/;
    const schema = z.object({
      whatsapp: z
        .string()
        .trim()
        .max(32, 'WhatsApp number is too long.')
        .regex(phonePattern, 'Enter a valid WhatsApp phone number.'),
      phone: z
        .string()
        .trim()
        .max(32, 'Telephone number is too long.')
        .regex(phonePattern, 'Enter a valid telephone number.'),
      email: z
        .string()
        .trim()
        .max(120, 'Email address is too long.')
        .refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter a valid email address.'),
      officeAddress: z.string().trim().max(400, 'Office address must be 400 characters or fewer.'),
      officeHours: z.string().trim().max(160, 'Office hours must be 160 characters or fewer.').optional().default(''),
    });
    const body = schema.parse(req.body ?? {});
    const previous = await getCustomerCareContact();

    const [created] = await db
      .insert(auditEvents)
      .values({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: req.actor!.role,
        action: 'CUSTOMER_CARE_CONTACT_UPDATED',
        entityType: 'customer_care_contact',
        entityId: 'primary',
        previousValue: {
          whatsapp: previous.whatsapp,
          phone: previous.phone,
          email: previous.email,
          officeAddress: previous.officeAddress,
          officeHours: previous.officeHours,
        },
        newValue: {
          whatsapp: body.whatsapp,
          phone: body.phone,
          email: body.email,
          officeAddress: body.officeAddress,
          officeHours: body.officeHours,
        },
        reason: 'Head Admin updated customer care and head office details',
      })
      .returning();

    res.json({
      ok: true,
      customerCare: {
        whatsapp: body.whatsapp,
        phone: body.phone,
        email: body.email,
        officeAddress: body.officeAddress,
        officeHours: body.officeHours,
        updatedAt: created.createdAt ? new Date(created.createdAt).toISOString() : new Date().toISOString(),
        updatedByEmail: req.actor!.email || 'Head Admin',
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save customer care contact details.');
  }
});

app.get('/api/payments/config', async (_req, res) => {
  try {
    const settings = await getSettings();
    const paystack = getPaystackStatus();
    res.json({
      ...paystack,
      currencyCode: settings.currencyCode,
      currencySymbol: settings.currencySymbol,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load payment gateway status.');
  }
});

interface LocationsTreePayload {
  countries: Array<typeof countries.$inferSelect>;
  regions: Array<typeof regions.$inferSelect>;
  cities: Array<typeof cities.$inferSelect>;
  areas: Array<typeof areas.$inferSelect>;
  deliveryPoints: Array<typeof deliveryPoints.$inferSelect>;
  collectionCentres: Array<typeof collectionCentres.$inferSelect>;
}

const LOCATIONS_CACHE_TTL_MS = 10 * 60_000;
const LOCATIONS_SNAPSHOT_FILE = '/tmp/dwadie-locations-cache.json';

function readLocationsSnapshotFile(): { data: LocationsTreePayload; fetchedAt: number } | null {
  try {
    if (!fs.existsSync(LOCATIONS_SNAPSHOT_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(LOCATIONS_SNAPSHOT_FILE, 'utf8')) as {
      data?: Partial<LocationsTreePayload>;
      fetchedAt?: number;
    };
    const d = raw?.data;
    if (
      d &&
      Array.isArray(d.countries) &&
      d.countries.length > 0 &&
      Array.isArray(d.regions) &&
      Array.isArray(d.cities) &&
      Array.isArray(d.areas) &&
      Array.isArray(d.deliveryPoints) &&
      Array.isArray(d.collectionCentres)
    ) {
      return {
        data: d as LocationsTreePayload,
        fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : 0,
      };
    }
  } catch {
    // ignore corrupt snapshot file and fetch fresh from Cloud SQL
  }
  return null;
}

function writeLocationsSnapshotFile(data: LocationsTreePayload, fetchedAt: number): void {
  try {
    fs.writeFileSync(LOCATIONS_SNAPSHOT_FILE, JSON.stringify({ data, fetchedAt }), 'utf8');
  } catch {
    // ignore filesystem errors in read-only runtimes
  }
}

function removeLocationsSnapshotFile(): void {
  try {
    if (fs.existsSync(LOCATIONS_SNAPSHOT_FILE)) fs.unlinkSync(LOCATIONS_SNAPSHOT_FILE);
  } catch {
    // ignore
  }
}

const BUNDLED_LOCATIONS_FILE = path.resolve(process.cwd(), 'src/data/ghanaLocations.json');

function readBundledLocationsFallback(): LocationsTreePayload | null {
  try {
    if (!fs.existsSync(BUNDLED_LOCATIONS_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(BUNDLED_LOCATIONS_FILE, 'utf8')) as Partial<LocationsTreePayload>;
    if (
      Array.isArray(raw.countries) &&
      raw.countries.length > 0 &&
      Array.isArray(raw.regions) &&
      Array.isArray(raw.cities) &&
      Array.isArray(raw.areas)
    ) {
      return {
        countries: raw.countries,
        regions: raw.regions,
        cities: raw.cities,
        areas: raw.areas,
        deliveryPoints: Array.isArray(raw.deliveryPoints) ? raw.deliveryPoints : [],
        collectionCentres: Array.isArray(raw.collectionCentres) ? raw.collectionCentres : [],
      };
    }
  } catch {
    // ignore
  }
  return null;
}

const BUNDLED_LOCATIONS_FALLBACK = readBundledLocationsFallback();
let cachedLocationsTree: { data: LocationsTreePayload; fetchedAt: number } | null =
  readLocationsSnapshotFile() ||
  (BUNDLED_LOCATIONS_FALLBACK ? { data: BUNDLED_LOCATIONS_FALLBACK, fetchedAt: 0 } : null);
let locationsFetchInFlight: Promise<LocationsTreePayload> | null = null;

function invalidateLocationsCache() {
  cachedLocationsTree = null;
  removeLocationsSnapshotFile();
}

function extractSafeDbErrorCode(err: unknown): string {
  const chain: unknown[] = [];
  let cur: unknown = err;
  for (let i = 0; i < 4 && cur; i++) {
    chain.push(cur);
    if (typeof cur === 'object' && cur !== null && 'cause' in cur) {
      cur = (cur as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  for (const item of chain) {
    if (item && typeof item === 'object' && 'code' in item) {
      const code = (item as { code?: unknown }).code;
      if (typeof code === 'string' && code.length > 0 && code.length <= 40) {
        return code;
      }
    }
  }
  for (const item of chain) {
    const msg = item instanceof Error ? item.message : typeof item === 'string' ? item : '';
    if (!msg) continue;
    if (/client password must be a string/i.test(msg)) return 'MISSING_SQL_PASSWORD';
    if (/connection terminated due to connection timeout/i.test(msg)) return 'CONN_TIMEOUT';
    if (/connection terminated unexpectedly/i.test(msg)) return 'CONN_TERMINATED';
    if (/timeout exceeded when trying to connect/i.test(msg)) return 'POOL_CONNECT_TIMEOUT';
    if (/no such file or directory/i.test(msg)) return 'SOCKET_ENOENT';
    if (/econnrefused/i.test(msg)) return 'ECONNREFUSED';
    if (/econnreset/i.test(msg)) return 'ECONNRESET';
    if (/relation .* does not exist/i.test(msg)) return 'MISSING_TABLE';
    if (/column .* does not exist/i.test(msg)) return 'MISSING_COLUMN';
    if (/sasl|scram/i.test(msg)) return 'AUTH_SASL';
    if (/ssl/i.test(msg)) return 'SSL_ERROR';
    if (/terminating connection/i.test(msg)) return 'DB_TERMINATED';
    if (/starting up/i.test(msg)) return 'DB_STARTING';
  }
  if (!process.env['SQL_HOST']) return 'MISSING_SQL_HOST';
  const deepest = chain[chain.length - 1];
  if (deepest instanceof Error && deepest.name) return deepest.name;
  return 'UNKNOWN';
}

async function fetchLocationsTreeFromDb(): Promise<LocationsTreePayload> {
  // Run sequentially so loading locations uses 1 pooled connection instead of 6 parallel ones
  const allCountries = await db.select().from(countries).where(eq(countries.active, true));
  const allRegions = await db.select().from(regions).where(eq(regions.active, true));
  const allCities = await db.select().from(cities).where(eq(cities.active, true));
  const allAreas = await db.select().from(areas).where(eq(areas.active, true));
  const allDlv = await db.select().from(deliveryPoints).where(eq(deliveryPoints.active, true));
  const allCol = await db.select().from(collectionCentres).where(eq(collectionCentres.active, true));
  return {
    countries: allCountries,
    regions: allRegions,
    cities: allCities,
    areas: allAreas,
    deliveryPoints: allDlv,
    collectionCentres: allCol,
  };
}

async function loadLocationsTreeWithRetry(): Promise<LocationsTreePayload> {
  if (locationsFetchInFlight) return locationsFetchInFlight;
  const retryDelaysMs = [500, 1000, 2000, 3000, 3500];
  const task = (async () => {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const data = await fetchLocationsTreeFromDb();
        const fetchedAt = Date.now();
        cachedLocationsTree = { data, fetchedAt };
        writeLocationsSnapshotFile(data, fetchedAt);
        return data;
      } catch (err) {
        lastErr = err;
        const code = extractSafeDbErrorCode(err);
        if (attempt < retryDelaysMs.length) {
          console.warn(
            `Locations query transient failure (attempt ${attempt + 1}, code=${code}), retrying in ${retryDelaysMs[attempt]}ms`,
          );
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        }
      }
    }
    throw lastErr;
  })();
  locationsFetchInFlight = task;
  try {
    return await task;
  } finally {
    if (locationsFetchInFlight === task) locationsFetchInFlight = null;
  }
}

// Automatically clear locations cache when Head Admin updates locations or facilities
app.use('/api/admin', (req, res, next) => {
  if (
    req.method !== 'GET' &&
    (req.path.startsWith('/locations/') || req.path.startsWith('/facilities/'))
  ) {
    res.on('finish', () => {
      if (res.statusCode < 400) invalidateLocationsCache();
    });
  }
  next();
});

app.get('/api/locations/tree', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  if (cachedLocationsTree) {
    res.json(cachedLocationsTree.data);
    if (now - cachedLocationsTree.fetchedAt >= LOCATIONS_CACHE_TTL_MS) {
      // Stale-while-revalidate in the background so users never hit cold-proxy errors
      loadLocationsTreeWithRetry().catch((err) => {
        const code = extractSafeDbErrorCode(err);
        console.warn(`Background locations refresh failed (code=${code})`);
      });
    }
    return;
  }

  try {
    const data = await loadLocationsTreeWithRetry();
    res.json(data);
  } catch (err) {
    const code = extractSafeDbErrorCode(err);
    console.error(`Failed to load locations (code=${code}):`, err);
    res.status(500).json({ error: 'Failed to load locations.', code });
  }
});

const MARKETPLACE_CACHE_TTL_MS = 10_000;
const MARKETPLACE_STALE_FALLBACK_MS = 5 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MarketplaceSnapshot {
  settings: Awaited<ReturnType<typeof getSettings>>;
  allCategories: (typeof categories.$inferSelect)[];
  approvedTraders: (typeof traderProfiles.$inferSelect)[];
  allProducts: (typeof products.$inferSelect)[];
  activeLives: (typeof liveSessions.$inferSelect)[];
  allRegions: (typeof regions.$inferSelect)[];
  allCities: (typeof cities.$inferSelect)[];
  allAreas: (typeof areas.$inferSelect)[];
  recentSubs: (typeof traderSubOrders.$inferSelect)[];
  subItems: (typeof orderItems.$inferSelect)[];
  livePartRows: Array<{ userId: string | null; sessionId: string }>;
  activeSponsorAds: Awaited<ReturnType<typeof loadSponsorAds>>;
  fetchedAt: number;
}

let cachedMarketplaceSnapshot: MarketplaceSnapshot | null = null;
let marketplaceFetchInFlight: Promise<MarketplaceSnapshot> | null = null;

function invalidateMarketplaceCache(): void {
  cachedMarketplaceSnapshot = null;
}

async function fetchMarketplaceSnapshotFromDb(): Promise<MarketplaceSnapshot> {
  await seedStarterMarketplaceData();

  // Batch into two small groups so we never saturate the pg pool (max 10 connections)
  const [settings, allCategories, approvedTraders, allProducts, activeLives] = await Promise.all([
    getSettings(),
    db.select().from(categories).where(eq(categories.active, true)).orderBy(asc(categories.sortOrder), asc(categories.name)),
    loadApprovedTradersSafe(),
    db
      .select()
      .from(products)
      .where(eq(products.moderationStatus, 'APPROVED'))
      .orderBy(desc(products.isFeatured), desc(products.createdAt)),
    loadActiveLiveSessionsSafe(),
  ]);

  const [allRegions, allCities, allAreas, recentSubs, livePartRows, activeSponsorAds] = await Promise.all([
    db.select().from(regions),
    db.select().from(cities),
    db.select().from(areas),
    db.select().from(traderSubOrders).orderBy(desc(traderSubOrders.createdAt)).limit(10),
    db.select({ userId: liveParticipants.userId, sessionId: liveParticipants.sessionId }).from(liveParticipants),
    loadSponsorAds(true),
  ]);

  const subIds = recentSubs.map((s) => s.id);
  const subItems = subIds.length
    ? await db.select().from(orderItems).where(inArray(orderItems.subOrderId, subIds))
    : [];

  return {
    settings,
    allCategories,
    approvedTraders,
    allProducts,
    activeLives,
    allRegions,
    allCities,
    allAreas,
    recentSubs,
    subItems,
    livePartRows,
    activeSponsorAds,
    fetchedAt: Date.now(),
  };
}

async function loadMarketplaceSnapshot(forceRefresh = false): Promise<MarketplaceSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedMarketplaceSnapshot && now - cachedMarketplaceSnapshot.fetchedAt < MARKETPLACE_CACHE_TTL_MS) {
    return cachedMarketplaceSnapshot;
  }
  if (marketplaceFetchInFlight) return marketplaceFetchInFlight;

  const task = (async () => {
    const retryDelays = [350, 900];
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const snap = await fetchMarketplaceSnapshotFromDb();
        cachedMarketplaceSnapshot = snap;
        return snap;
      } catch (err) {
        lastErr = err;
        const code = extractSafeDbErrorCode(err);
        if (code === '42703') {
          break;
        }
        if (attempt < retryDelays.length) {
          console.warn(`Marketplace snapshot retry ${attempt + 1} (code=${code}) in ${retryDelays[attempt]}ms`);
          await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        }
      }
    }
    if (cachedMarketplaceSnapshot && Date.now() - cachedMarketplaceSnapshot.fetchedAt < MARKETPLACE_STALE_FALLBACK_MS) {
      console.warn('Serving stale marketplace snapshot after transient DB error.');
      return cachedMarketplaceSnapshot;
    }
    throw lastErr;
  })();

  marketplaceFetchInFlight = task;
  try {
    return await task;
  } finally {
    if (marketplaceFetchInFlight === task) marketplaceFetchInFlight = null;
  }
}

// Keep marketplace cache fresh whenever traders, admins, products, or live rooms mutate data
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const p = req.path;
    if (
      p.startsWith('/products') ||
      p.startsWith('/trader/') ||
      p.startsWith('/live/sessions') ||
      p.startsWith('/admin/') ||
      p.startsWith('/orders')
    ) {
      res.on('finish', () => {
        if (res.statusCode < 400) invalidateMarketplaceCache();
      });
    }
  }
  next();
});

app.get('/api/categories', async (req, res) => {
  try {
    const regionId = typeof req.query.regionId === 'string' && req.query.regionId ? req.query.regionId : null;
    const cityId = typeof req.query.cityId === 'string' && req.query.cityId ? req.query.cityId : null;
    const areaId = typeof req.query.areaId === 'string' && req.query.areaId ? req.query.areaId : null;
    const scope = req.query.scope === 'all' ? 'all' : 'location';

    const snap = await loadMarketplaceSnapshot();
    const catRows = snap.allCategories;
    const traderRows = snap.approvedTraders;
    const productRows = snap.allProducts.filter((p) => p.available);
    const liveRows = snap.activeLives;

    const matchesLoc = (t: { regionId: string | null; cityId: string | null; areaId: string | null }) => {
      if (scope === 'all') return true;
      if (areaId) return t.areaId === areaId;
      if (cityId) return t.cityId === cityId;
      if (regionId) return t.regionId === regionId;
      return true;
    };

    const scopedTraders = traderRows.filter(matchesLoc);
    const scopedTraderIds = new Set(scopedTraders.map((t) => t.id));
    const traderById = new Map(traderRows.map((t) => [t.id, t]));
    const regionMap = new Map(snap.allRegions.map((r) => [r.id, r]));
    const cityMap = new Map(snap.allCities.map((c) => [c.id, c]));
    const liveSessionByTraderId = new Map<string, (typeof liveRows)[number]>();
    for (const s of liveRows) {
      if (!liveSessionByTraderId.has(s.traderId)) liveSessionByTraderId.set(s.traderId, s);
    }
    const productCatById = new Map<string, string>();
    for (const p of productRows) {
      if (p.categoryId) productCatById.set(p.id, p.categoryId);
    }

    const traderCountByCat = new Map<string, Set<string>>();
    const liveTraderCountByCat = new Map<string, Set<string>>();
    const allLiveTraderCountByCat = new Map<string, Set<string>>();
    const productCountByCat = new Map<string, number>();

    const addLiveCat = (catId: string, traderId: string, isScoped: boolean) => {
      if (!allLiveTraderCountByCat.has(catId)) allLiveTraderCountByCat.set(catId, new Set());
      allLiveTraderCountByCat.get(catId)!.add(traderId);
      if (isScoped) {
        if (!liveTraderCountByCat.has(catId)) liveTraderCountByCat.set(catId, new Set());
        liveTraderCountByCat.get(catId)!.add(traderId);
      }
    };

    for (const t of traderRows) {
      if (!t.categoryId) continue;
      const isScoped = scopedTraderIds.has(t.id);
      if (isScoped) {
        if (!traderCountByCat.has(t.categoryId)) traderCountByCat.set(t.categoryId, new Set());
        traderCountByCat.get(t.categoryId)!.add(t.id);
      }
      if (liveSessionByTraderId.has(t.id)) {
        addLiveCat(t.categoryId, t.id, isScoped);
      }
    }
    for (const p of productRows) {
      if (!p.categoryId) continue;
      const isScoped = scopedTraderIds.has(p.traderId);
      if (isScoped) {
        productCountByCat.set(p.categoryId, (productCountByCat.get(p.categoryId) ?? 0) + 1);
        if (!traderCountByCat.has(p.categoryId)) traderCountByCat.set(p.categoryId, new Set());
        traderCountByCat.get(p.categoryId)!.add(p.traderId);
      }
      if (liveSessionByTraderId.has(p.traderId)) {
        addLiveCat(p.categoryId, p.traderId, isScoped);
      }
    }
    for (const s of liveRows) {
      if (!s.activeProductId) continue;
      const activeCat = productCatById.get(s.activeProductId);
      if (!activeCat) continue;
      const isScoped = scopedTraderIds.has(s.traderId);
      if (isScoped) {
        if (!traderCountByCat.has(activeCat)) traderCountByCat.set(activeCat, new Set());
        traderCountByCat.get(activeCat)!.add(s.traderId);
      }
      addLiveCat(activeCat, s.traderId, isScoped);
    }

    const toLiveTraderSummary = (traderId: string) => {
      const tr = traderById.get(traderId);
      const sess = liveSessionByTraderId.get(traderId);
      if (!tr || !sess) return null;
      return {
        id: tr.id,
        businessName: tr.businessName,
        liveSessionId: sess.id,
        liveSessionTitle: sess.title ?? '',
        liveViewerCount: sess.viewerCount ?? 0,
        cityName: tr.cityId ? cityMap.get(tr.cityId)?.name ?? '' : '',
        regionName: tr.regionId ? regionMap.get(tr.regionId)?.name ?? '' : '',
      };
    };

    res.json({
      categories: catRows.map((c) => {
        const scopedLiveIds = liveTraderCountByCat.get(c.id) ?? new Set<string>();
        const allLiveIds = allLiveTraderCountByCat.get(c.id) ?? new Set<string>();
        let otherLiveCount = 0;
        if (scope !== 'all') {
          for (const id of allLiveIds) {
            if (!scopedLiveIds.has(id)) otherLiveCount += 1;
          }
        }
        const liveTraders = Array.from(scopedLiveIds)
          .map(toLiveTraderSummary)
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .sort((a, b) => b.liveViewerCount - a.liveViewerCount);
        return {
          ...c,
          imageUrl: resolveCategoryImageUrl(c.slug, c.imageUrl),
          productCount: productCountByCat.get(c.id) ?? 0,
          traderCount: traderCountByCat.get(c.id)?.size ?? 0,
          liveTraderCount: liveTraders.length,
          otherRegionsLiveTraderCount: otherLiveCount,
          liveTraders,
        };
      }),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load categories.');
  }
});

// ── Authentication & Separated Login Portals ─────────────────────────────────
app.get('/api/auth/bootstrap-status', async (_req, res) => {
  try {
    const heads = await db
      .select({ id: adminAccounts.id })
      .from(adminAccounts)
      .where(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'))
      .limit(1);
    const ops = await db
      .select({ id: adminAccounts.id })
      .from(adminAccounts)
      .where(or(eq(adminAccounts.adminRole, 'COLLECTION_POINT_ADMIN'), eq(adminAccounts.adminRole, 'DELIVERY_POINT_ADMIN')))
      .limit(1);
    res.json({
      headAdminExists: heads.length > 0,
      opsAccountsExist: ops.length > 0,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to check setup status.');
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const actor = await resolveActorFromRequest(req);
    if (!actor) {
      res.json({ user: null });
      return;
    }
    let assignedFacility = null;
    if (actor.adminAccount?.assignedFacilityId) {
      if (actor.adminAccount.adminRole === 'COLLECTION_POINT_ADMIN') {
        const [f] = await db
          .select()
          .from(collectionCentres)
          .where(eq(collectionCentres.id, actor.adminAccount.assignedFacilityId))
          .limit(1);
        assignedFacility = f ? { kind: 'COLLECTION_CENTRE', ...f } : null;
      } else if (actor.adminAccount.adminRole === 'DELIVERY_POINT_ADMIN') {
        const [f] = await db
          .select()
          .from(deliveryPoints)
          .where(eq(deliveryPoints.id, actor.adminAccount.assignedFacilityId))
          .limit(1);
        assignedFacility = f ? { kind: 'DELIVERY_POINT', ...f } : null;
      }
    }

    let defaultDeliveryPoint = null;
    if (actor.customerProfile?.defaultDeliveryPointId) {
      const [dp] = await db
        .select()
        .from(deliveryPoints)
        .where(eq(deliveryPoints.id, actor.customerProfile.defaultDeliveryPointId))
        .limit(1);
      defaultDeliveryPoint = dp || null;
    }

    const unreadNotifs = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, actor.userId), eq(notifications.read, false)));

    let assignedRegionName: string | null = null;
    if (actor.adminAccount?.assignedRegionId) {
      const [reg] = await db
        .select({ name: regions.name })
        .from(regions)
        .where(eq(regions.id, actor.adminAccount.assignedRegionId))
        .limit(1);
      assignedRegionName = reg?.name ?? null;
    }

    let walletBalance: string | undefined;
    if (actor.customerProfile) {
      const bal = await getCustomerWalletBalance(actor.customerProfile.id);
      walletBalance = bal.toFixed(2);
    }

    let traderWalletBalance: string | undefined;
    if (actor.traderProfile) {
      const tBal = await getTraderWalletBalance(actor.traderProfile.id);
      traderWalletBalance = tBal.toFixed(2);
    }

    res.json({
      user: {
        ...actor,
        adminAccount: actor.adminAccount
          ? { ...actor.adminAccount, assignedRegionName }
          : null,
        customerProfile: actor.customerProfile
          ? { ...actor.customerProfile, walletBalance: walletBalance ?? '0.00' }
          : null,
        traderProfile: actor.traderProfile
          ? { ...actor.traderProfile, walletBalance: traderWalletBalance ?? '0.00' }
          : null,
        assignedFacility,
        defaultDeliveryPoint,
        unreadNotifications: unreadNotifs[0]?.count ?? 0,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load profile.');
  }
});

// One-time initial Head Admin bootstrap (disabled forever once a Main Head Admin exists)
app.post('/api/auth/admin/bootstrap', async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      email: z.string().email(),
      password: z.string().min(8).max(128),
    });
    const body = schema.parse(req.body);

    const existing = await db
      .select({ id: adminAccounts.id })
      .from(adminAccounts)
      .where(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'A Main Head Admin account already exists. Please sign in.' });
      return;
    }

    await seedStarterMarketplaceData();

    const email = body.email.toLowerCase().trim();
    const passwordHash = await hashPassword(body.password);

    const [createdUser] = await db
      .insert(users)
      .values({
        email,
        fullName: body.fullName.trim(),
        role: 'MAIN_HEAD_ADMIN',
        status: 'ACTIVE',
        passwordHash,
      })
      .returning();

    const staffCode = await generateRef('STF-HEAD');
    await db.insert(adminAccounts).values({
      userId: createdUser.id,
      staffCode,
      adminRole: 'MAIN_HEAD_ADMIN',
      active: true,
      lastLoginAt: new Date(),
    });

    await logAuditEvent({
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'HEAD_ADMIN_BOOTSTRAPPED',
      entityType: 'admin_accounts',
      entityId: staffCode,
      reason: 'Initial Main Head Admin account setup',
    });

    const token = signSessionToken({ userId: createdUser.id, role: 'MAIN_HEAD_ADMIN' });
    setSessionCookie(res, token, req);
    const actor = await loadActorByUserId(createdUser.id);
    res.status(201).json({ user: actor, sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Failed to initialize Head Admin account.');
  }
});

// Dedicated Head Admin Login (/admin/login ONLY)
app.post('/api/auth/admin/login', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(1),
    });
    const body = schema.parse(req.body);
    const id = body.identifier.trim().toLowerCase();

    let [user] = await db.select().from(users).where(eq(users.email, id)).limit(1);
    if (!user) {
      const [adm] = await db
        .select()
        .from(adminAccounts)
        .where(eq(adminAccounts.staffCode, body.identifier.trim().toUpperCase()))
        .limit(1);
      if (adm) {
        [user] = await db.select().from(users).where(eq(users.id, adm.userId)).limit(1);
      }
    }

    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    if (user.role !== 'MAIN_HEAD_ADMIN') {
      res.status(403).json({
        error:
          user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN'
            ? 'Facility admins must sign in via the shared operations link at /ops/login.'
            : 'This login portal is strictly reserved for the Main Head Admin.',
      });
      return;
    }

    const [admin] = await db.select().from(adminAccounts).where(eq(adminAccounts.userId, user.id)).limit(1);
    if (!admin || !admin.active) {
      res.status(403).json({ error: 'This Head Admin account has been deactivated.' });
      return;
    }

    await db.update(adminAccounts).set({ lastLoginAt: new Date() }).where(eq(adminAccounts.id, admin.id));
    await logAuditEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'HEAD_ADMIN_LOGIN',
      entityType: 'admin_accounts',
      entityId: admin.staffCode,
    });

    const token = signSessionToken({ userId: user.id, role: 'MAIN_HEAD_ADMIN' });
    setSessionCookie(res, token, req);
    const actor = await loadActorByUserId(user.id);
    res.json({ user: actor, sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sign in.');
  }
});

// Unified Collection Point & Delivery Point Shared Login (/ops/login ONLY)
app.post('/api/auth/ops/login', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(1),
      expectedRole: z.enum(['ANY', 'COLLECTION_POINT_ADMIN', 'DELIVERY_POINT_ADMIN', 'REGIONAL_MANAGER']).optional(),
    });
    const body = schema.parse(req.body);
    const idLower = body.identifier.trim().toLowerCase();

    let [user] = await db.select().from(users).where(eq(users.email, idLower)).limit(1);
    if (!user) {
      const [adm] = await db
        .select()
        .from(adminAccounts)
        .where(eq(adminAccounts.staffCode, body.identifier.trim().toUpperCase()))
        .limit(1);
      if (adm) {
        [user] = await db.select().from(users).where(eq(users.id, adm.userId)).limit(1);
      }
    }

    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid Staff ID, email, or password.' });
      return;
    }

    if (
      user.role !== 'COLLECTION_POINT_ADMIN' &&
      user.role !== 'DELIVERY_POINT_ADMIN' &&
      user.role !== 'REGIONAL_MANAGER'
    ) {
      res.status(403).json({
        error:
          user.role === 'MAIN_HEAD_ADMIN'
            ? 'Main Head Admin must sign in using the dedicated portal at /admin/login.'
            : 'This portal is for Regional Managers, Collection Point, and Delivery Point staff only.',
      });
      return;
    }

    if (
      body.expectedRole &&
      body.expectedRole !== 'ANY' &&
      user.role !== body.expectedRole
    ) {
      const roleLabel =
        user.role === 'REGIONAL_MANAGER'
          ? 'Regional Manager'
          : user.role === 'COLLECTION_POINT_ADMIN'
            ? 'Collection Point Admin'
            : 'Delivery Point Admin';
      res.status(403).json({
        error: `This account is assigned as ${roleLabel}. Switch the role tab or leave it on auto-detect.`,
      });
      return;
    }

    const [admin] = await db.select().from(adminAccounts).where(eq(adminAccounts.userId, user.id)).limit(1);
    if (!admin || !admin.active) {
      res.status(403).json({ error: 'This facility staff account is inactive.' });
      return;
    }

    await db.update(adminAccounts).set({ lastLoginAt: new Date() }).where(eq(adminAccounts.id, admin.id));
    await logAuditEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'OPS_PORTAL_LOGIN',
      entityType: 'admin_accounts',
      entityId: admin.staffCode,
    });

    const token = signSessionToken({ userId: user.id, role: user.role });
    setSessionCookie(res, token, req);
    const actor = await loadActorByUserId(user.id);
    res.json({ user: actor, sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Failed to sign in to operations portal.');
  }
});

// Helper to locate a user by email or Ghanaian/international WhatsApp/phone number
async function findUserByPhoneOrWhatsApp(rawPhone: string) {
  const trimmed = rawPhone.trim();
  const compact = trimmed.replace(/[\s\-().]/g, '');
  const normalized = normalizeWhatsAppNumber(trimmed);
  const candidates = new Set<string>([trimmed, compact]);
  const digitsOnly = compact.replace(/\D/g, '');
  if (digitsOnly) {
    candidates.add(digitsOnly);
    if (digitsOnly.length === 9 && /^[1-9]/.test(digitsOnly)) {
      candidates.add(`0${digitsOnly}`);
      candidates.add(`+233${digitsOnly}`);
      candidates.add(`233${digitsOnly}`);
    } else if (digitsOnly.length === 10 && digitsOnly.startsWith('0')) {
      candidates.add(digitsOnly.slice(1));
      candidates.add(`+233${digitsOnly.slice(1)}`);
      candidates.add(`233${digitsOnly.slice(1)}`);
    }
  }
  if (normalized) {
    candidates.add(normalized);
    candidates.add(normalized.slice(1)); // digits without '+'
    if (normalized.startsWith('+233') && normalized.length === 13) {
      candidates.add(`0${normalized.slice(4)}`);
      candidates.add(normalized.slice(4)); // legacy 9-digit local format
    }
  }
  const list = [...candidates].filter(Boolean);
  if (list.length === 0) return undefined;
  try {
    const [found] = await db
      .select()
      .from(users)
      .where(or(inArray(users.whatsappNumber, list), inArray(users.phone, list)))
      .limit(1);
    return found;
  } catch (err) {
    const code = extractSafeDbErrorCode(err);
    if (code !== '42703') throw err;
    void ensureRuntimeSchema({ force: true });
    const [found] = await db
      .select()
      .from(users)
      .where(inArray(users.phone, list))
      .limit(1);
    return found;
  }
}

function buildSyntheticWhatsAppEmail(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  return `wa.${digits}@whatsapp.dwadie.local`;
}

function validateSafeEvidenceUrl(input: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (input === undefined || input === null || input === '') return { ok: true, value: null };
  if (typeof input !== 'string') return { ok: false, error: 'Invalid evidence format.' };
  const trimmed = input.trim();
  if (trimmed.startsWith('data:image/')) {
    const check = validateSafeAvatarDataUrl(trimmed);
    if (!check.ok) {
      return { ok: false, error: 'Evidence photo must be a JPG, PNG, or WebP image (max 500 KB).' };
    }
    return { ok: true, value: check.value };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Evidence link must start with https:// or http://.' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: 'Provide a valid evidence photo or https:// link.' };
  }
}

// Customer & Trader Marketplace Login (/login) — accepts Email OR WhatsApp/Phone number
app.post('/api/auth/login', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(1),
    });
    const body = schema.parse(req.body);
    const id = body.identifier.trim().toLowerCase();

    let user: typeof users.$inferSelect | undefined;
    [user] = await db.select().from(users).where(eq(users.email, id)).limit(1);
    if (!user) {
      user = await findUserByPhoneOrWhatsApp(body.identifier.trim());
    }
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      res.status(401).json({
        error: 'Invalid email, phone number, or password. If you signed up with Google, tap Continue with Google below.',
      });
      return;
    }
    if (user.role === 'MAIN_HEAD_ADMIN') {
      res.status(403).json({ error: 'Main Head Admin must sign in at /admin/login.' });
      return;
    }
    if (user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN') {
      res.status(403).json({ error: 'Facility staff must sign in at /ops/login.' });
      return;
    }
    const token = signSessionToken({ userId: user.id, role: user.role });
    setSessionCookie(res, token, req);
    const actor = await loadActorByUserId(user.id);
    res.json({ user: actor, sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Sign-in failed.');
  }
});

// Passwordless WhatsApp OTP Sign-In for Customers & Traders (no email required)
app.post('/api/auth/whatsapp/login-send', async (req, res) => {
  try {
    const schema = z.object({
      whatsappNumber: z.string().min(6).max(30),
      countryCode: z.string().regex(/^\+?\d{1,3}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid Ghanaian (+233) or international phone number.' });
      return;
    }
    const normalized = normalizeWhatsAppNumber(parsed.data.whatsappNumber, parsed.data.countryCode);
    if (!normalized) {
      res.status(400).json({
        error: 'Enter a valid phone number (e.g. 0241234567, +233241234567, or an international +countrycode number).',
      });
      return;
    }

    const otpSettings = await getSettings();
    const smsEnabled = Boolean(otpSettings.smsOtpEnabled);
    const whatsappEnabled = Boolean(otpSettings.whatsappOtpEnabled);
    if (!smsEnabled && !whatsappEnabled) {
      res.status(503).json({
        error: 'Sign in with your phone number or email and password.',
        configured: false,
      });
      return;
    }

    const providerStatus = getWhatsAppOtpProviderStatus();
    if (!providerStatus.configured) {
      res.status(503).json({
        error: 'SMS OTP sign-in is not active right now. Sign in with your phone number and password instead.',
        configured: false,
      });
      return;
    }

    await ensureDbReady();
    const user = await findUserByPhoneOrWhatsApp(normalized);
    if (!user) {
      res.status(404).json({
        error: 'No customer or trader account is registered with this phone number yet. Please create an account first.',
      });
      return;
    }
    if (user.role !== 'CUSTOMER' && user.role !== 'TRADER') {
      res.status(403).json({
        error: 'Staff and Admin accounts must sign in through their dedicated portal.',
      });
      return;
    }

    const [latest] = await db
      .select({ createdAt: verificationCodes.createdAt })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.userId, user.id),
          inArray(verificationCodes.channel, ['WHATSAPP_LOGIN_INFOBIP', 'WHATSAPP_LOGIN_WA_NOW', 'WHATSAPP_LOGIN_MC', 'WHATSAPP_LOGIN_NOVU']),
        ),
      )
      .orderBy(desc(verificationCodes.createdAt))
      .limit(1);

    if (latest) {
      const elapsedMs = Date.now() - new Date(latest.createdAt).getTime();
      if (elapsedMs < 60_000) {
        const retryAfterSeconds = Math.ceil((60_000 - elapsedMs) / 1000);
        res.status(429).json({
          error: `Please wait ${retryAfterSeconds}s before requesting another login code.`,
          retryAfterSeconds,
        });
        return;
      }
    }

    const expiresInMinutes = 10;
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

    await db
      .update(verificationCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationCodes.userId, user.id),
          inArray(verificationCodes.channel, ['WHATSAPP_LOGIN_INFOBIP', 'WHATSAPP_LOGIN_WA_NOW', 'WHATSAPP_LOGIN_MC', 'WHATSAPP_LOGIN_NOVU']),
          isNull(verificationCodes.usedAt),
        ),
      );

    if (providerStatus.provider === 'INFOBIP') {
      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const codeHash = await hashPassword(otpCode);
      const [created] = await db
        .insert(verificationCodes)
        .values({
          userId: user.id,
          channel: 'WHATSAPP_LOGIN_INFOBIP',
          targetPhone: normalized,
          targetEmail: user.email,
          codeHash,
          expiresAt,
        })
        .returning({ id: verificationCodes.id });
      const delivery = await sendOtpViaInfobip({
        whatsappNumber: normalized,
        countryCode: parsed.data.countryCode,
        otpCode,
        expiresInMinutes,
        channels: { sms: smsEnabled, whatsapp: whatsappEnabled },
      });
      if (!delivery.sent) {
        await db.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, created.id));
        res.status(delivery.configured ? 502 : 503).json({
          error: delivery.message || 'Could not deliver the SMS verification code via Infobip. You can also sign in with your phone number and password.',
        });
        return;
      }
    } else if (providerStatus.provider === 'NOVU') {
      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const codeHash = await hashPassword(otpCode);
      const [created] = await db
        .insert(verificationCodes)
        .values({
          userId: user.id,
          channel: 'WHATSAPP_LOGIN_NOVU',
          targetPhone: normalized,
          targetEmail: user.email,
          codeHash,
          expiresAt,
        })
        .returning({ id: verificationCodes.id });
      const delivery = await sendWhatsAppOtpViaNovu({
        subscriberId: user.id,
        whatsappNumber: normalized,
        email: user.email,
        fullName: user.fullName,
        otpCode,
        expiresInMinutes,
      });
      if (!delivery.sent) {
        await db.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, created.id));
        res.status(delivery.configured ? 502 : 503).json({
          error: delivery.message || 'Could not deliver the SMS login code right now.',
        });
        return;
      }
    }

    res.json({
      ok: true,
      whatsappNumber: normalized,
      expiresInMinutes,
      retryAfterSeconds: 60,
      message: `A 6-digit sign-in code has been sent via SMS to ${normalized}.`,
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not send SMS sign-in code.');
  }
});

app.post('/api/auth/whatsapp/login-verify', async (req, res) => {
  try {
    const schema = z.object({
      whatsappNumber: z.string().min(6).max(30),
      countryCode: z.string().regex(/^\+?\d{1,3}$/).optional(),
      code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit SMS code sent to your phone.'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid phone number and 6-digit code.' });
      return;
    }
    const normalized = normalizeWhatsAppNumber(parsed.data.whatsappNumber, parsed.data.countryCode);
    if (!normalized) {
      res.status(400).json({ error: 'Invalid phone number.' });
      return;
    }

    const user = await findUserByPhoneOrWhatsApp(normalized);
    if (!user || (user.role !== 'CUSTOMER' && user.role !== 'TRADER')) {
      res.status(401).json({ error: 'Invalid sign-in code or account.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(verificationCodes)
        .where(
          and(
            eq(verificationCodes.userId, user.id),
            inArray(verificationCodes.channel, ['WHATSAPP_LOGIN_INFOBIP', 'WHATSAPP_LOGIN_WA_NOW', 'WHATSAPP_LOGIN_MC', 'WHATSAPP_LOGIN_NOVU']),
            isNull(verificationCodes.usedAt),
            gt(verificationCodes.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(verificationCodes.createdAt))
        .limit(1)
        .for('update');

      if (!record) {
        return { ok: false as const, status: 400, error: 'No active login code found or it has expired. Request a new code.' };
      }
      if (record.attempts >= 5) {
        await tx.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, record.id));
        return { ok: false as const, status: 429, error: 'Too many incorrect attempts. Request a new code.' };
      }

      const isMc = record.channel === 'WHATSAPP_LOGIN_MC' || record.codeHash.startsWith('mc:');
      let matched = false;
      let providerErr: string | undefined;
      let invalidateNow = false;
      if (isMc) {
        const check = await verifyWhatsAppOtpViaMessageCentral({
          verificationId: record.codeHash.replace(/^mc:/, ''),
          code: parsed.data.code,
          whatsappNumber: record.targetPhone,
        });
        matched = check.verified;
        if (!check.verified) {
          providerErr = check.message;
          if (check.reason === 'EXPIRED' || check.reason === 'ALREADY_USED') invalidateNow = true;
          if (check.reason === 'PROVIDER_ERROR') {
            return { ok: false as const, status: 502, error: check.message || 'Unable to verify code right now.' };
          }
        }
      } else {
        matched = await verifyPassword(parsed.data.code, record.codeHash);
      }

      if (!matched) {
        const nextAttempts = record.attempts + 1;
        await tx
          .update(verificationCodes)
          .set({ attempts: nextAttempts, ...(invalidateNow || nextAttempts >= 5 ? { usedAt: new Date() } : {}) })
          .where(eq(verificationCodes.id, record.id));
        const left = Math.max(0, 5 - nextAttempts);
        return {
          ok: false as const,
          status: nextAttempts >= 5 ? 429 : 400,
          error: invalidateNow
            ? providerErr || 'Code expired. Request a new code.'
            : left > 0
              ? `${providerErr || 'Incorrect code.'} ${left} attempt${left === 1 ? '' : 's'} remaining.`
              : 'Too many incorrect attempts. Request a new code.',
        };
      }

      const now = new Date();
      await tx.update(verificationCodes).set({ usedAt: now }).where(eq(verificationCodes.id, record.id));
      await tx
        .update(users)
        .set({ whatsappNumber: normalized, whatsappVerified: true, whatsappVerifiedAt: now, updatedAt: now })
        .where(eq(users.id, user.id));
      return { ok: true as const };
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    const token = signSessionToken({ userId: user.id, role: user.role });
    setSessionCookie(res, token, req);
    res.json({ user: await loadActorByUserId(user.id), sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'SMS sign-in failed.');
  }
});

// ── Forgot Password (Customers & Traders) & Head Admin Recovery Key ──────────
function normalizeRecoveryKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

function timingSafeTextDigestMatch(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function findMarketplaceUserByIdentifier(identifier: string) {
  const trimmed = identifier.trim();
  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();
  let user: (typeof users.$inferSelect) | undefined = (
    await db.select().from(users).where(eq(users.email, lower)).limit(1)
  )[0];
  if (!user) {
    user = await findUserByPhoneOrWhatsApp(trimmed);
  }
  if (!user) {
    const [cust] = await db.select({ userId: customerProfiles.userId }).from(customerProfiles).where(eq(customerProfiles.marketId, upper)).limit(1);
    if (cust) {
      [user] = await db.select().from(users).where(eq(users.id, cust.userId)).limit(1);
    }
  }
  if (!user) {
    const [trad] = await db.select({ userId: traderProfiles.userId }).from(traderProfiles).where(eq(traderProfiles.marketId, upper)).limit(1);
    if (trad) {
      [user] = await db.select().from(users).where(eq(users.id, trad.userId)).limit(1);
    }
  }
  return user;
}

const PASSWORD_RESET_CHANNELS = ['PASSWORD_RESET_INFOBIP', 'PASSWORD_RESET_WA_NOW', 'PASSWORD_RESET_MC', 'PASSWORD_RESET_NOVU', 'ADMIN_PASSWORD_RESET'] as const;

app.post('/api/auth/forgot-password/send', async (req, res) => {
  try {
    const parsed = z.object({ identifier: z.string().trim().min(3).max(160) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your registered email address, phone number, or Market ID.' });
      return;
    }

    const otpSettings = await getSettings();
    const smsEnabled = Boolean(otpSettings.smsOtpEnabled);
    const whatsappEnabled = Boolean(otpSettings.whatsappOtpEnabled);
    if (!smsEnabled && !whatsappEnabled) {
      res.json({
        ok: true,
        otpConfigured: false,
        message: 'Enter a 6-digit reset code issued by Dwadie Head Admin, or tap "Request Head Admin Reset Help" below.',
      });
      return;
    }

    const providerStatus = getWhatsAppOtpProviderStatus();
    if (!providerStatus.configured) {
      res.json({
        ok: true,
        otpConfigured: false,
        message: 'SMS reset codes are not active right now. Enter a 6-digit reset code issued by Dwadie Head Admin, or tap "Request Head Admin Reset Help" below.',
      });
      return;
    }

    await ensureDbReady();
    const user = await findMarketplaceUserByIdentifier(parsed.data.identifier);
    const neutralMessage = 'If a customer or trader account matches those details, a 6-digit password reset code has been sent via SMS to its phone number.';

    if (!user || (user.role !== 'CUSTOMER' && user.role !== 'TRADER')) {
      res.json({ ok: true, otpConfigured: true, message: neutralMessage });
      return;
    }
    const targetPhone = user.whatsappNumber || user.phone;
    const normalizedPhone = targetPhone ? normalizeWhatsAppNumber(targetPhone) : null;
    if (!normalizedPhone) {
      res.json({ ok: true, otpConfigured: true, message: neutralMessage });
      return;
    }

    const [latest] = await db
      .select({ createdAt: verificationCodes.createdAt })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.userId, user.id),
          inArray(verificationCodes.channel, ['PASSWORD_RESET_INFOBIP', 'PASSWORD_RESET_WA_NOW', 'PASSWORD_RESET_MC', 'PASSWORD_RESET_NOVU']),
        ),
      )
      .orderBy(desc(verificationCodes.createdAt))
      .limit(1);
    if (latest && Date.now() - new Date(latest.createdAt).getTime() < 60_000) {
      const retryAfterSeconds = Math.ceil((60_000 - (Date.now() - new Date(latest.createdAt).getTime())) / 1000);
      res.status(429).json({ error: `Please wait ${retryAfterSeconds}s before requesting another reset code.` });
      return;
    }

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await db
      .update(verificationCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationCodes.userId, user.id),
          inArray(verificationCodes.channel, ['PASSWORD_RESET_INFOBIP', 'PASSWORD_RESET_WA_NOW', 'PASSWORD_RESET_MC', 'PASSWORD_RESET_NOVU']),
          isNull(verificationCodes.usedAt),
        ),
      );

    if (providerStatus.provider === 'INFOBIP') {
      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const codeHash = await hashPassword(otpCode);
      const [created] = await db
        .insert(verificationCodes)
        .values({
          userId: user.id,
          channel: 'PASSWORD_RESET_INFOBIP',
          targetPhone: normalizedPhone,
          targetEmail: user.email,
          codeHash,
          expiresAt,
        })
        .returning({ id: verificationCodes.id });
      const delivery = await sendOtpViaInfobip({
        whatsappNumber: normalizedPhone,
        otpCode,
        expiresInMinutes: 10,
        channels: { sms: smsEnabled, whatsapp: whatsappEnabled },
      });
      if (!delivery.sent) {
        await db.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, created.id));
        res.status(502).json({ error: 'Could not deliver the reset code via Infobip right now. You can request Head Admin Reset Help instead.' });
        return;
      }
    } else {
      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const codeHash = await hashPassword(otpCode);
      const [created] = await db
        .insert(verificationCodes)
        .values({
          userId: user.id,
          channel: 'PASSWORD_RESET_NOVU',
          targetPhone: normalizedPhone,
          targetEmail: user.email,
          codeHash,
          expiresAt,
        })
        .returning({ id: verificationCodes.id });
      const delivery = await sendWhatsAppOtpViaNovu({
        subscriberId: user.id,
        whatsappNumber: normalizedPhone,
        email: user.email,
        fullName: user.fullName,
        otpCode,
        expiresInMinutes: 10,
      });
      if (!delivery.sent) {
        await db.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, created.id));
        res.status(502).json({ error: 'Could not deliver the SMS reset code right now. You can request Head Admin Reset Help instead.' });
        return;
      }
    }

    res.json({ ok: true, otpConfigured: true, message: neutralMessage });
  } catch (err) {
    handleRouteError(res, err, 'Could not start password reset.');
  }
});

app.post('/api/auth/forgot-password/request-help', async (req, res) => {
  try {
    const parsed = z.object({
      identifier: z.string().trim().min(3).max(160),
      contactNote: z.string().trim().max(240).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your registered email address, phone number, or Market ID.' });
      return;
    }

    await ensureDbReady();
    const user = await findMarketplaceUserByIdentifier(parsed.data.identifier);
    if (user && (user.role === 'CUSTOMER' || user.role === 'TRADER')) {
      await logAuditEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'PASSWORD_RESET_HELP_REQUEST',
        entityType: 'password_reset_request',
        entityId: user.id,
        newValue: {
          identifier: parsed.data.identifier,
          fullName: user.fullName,
          email: user.email,
          phone: user.whatsappNumber || user.phone || null,
          role: user.role,
          contactNote: parsed.data.contactNote || '',
          requestedAt: new Date().toISOString(),
        },
      });
      const headAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'MAIN_HEAD_ADMIN'), eq(users.status, 'ACTIVE')));
      for (const admin of headAdmins) {
        await db.insert(notifications).values({
          userId: admin.id,
          title: `Password reset request (${user.role})`,
          message: `${user.fullName} requested a password reset code. Open Settings → Account Recovery to issue one.`,
          linkPath: '/admin',
        });
      }
    }

    res.json({
      ok: true,
      message: 'If your account exists, the Dwadie Head Admin office has been notified. Enter the 6-digit reset code they share with you below to set your new password.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not submit password reset request.');
  }
});

app.post('/api/auth/forgot-password/verify', async (req, res) => {
  try {
    const parsed = z.object({
      identifier: z.string().trim().min(3).max(160),
      code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit reset code.'),
      newPassword: z.string().min(6, 'New password must be at least 6 characters.').max(128),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check your inputs and try again.' });
      return;
    }

    await ensureDbReady();
    const user = await findMarketplaceUserByIdentifier(parsed.data.identifier);
    if (!user || (user.role !== 'CUSTOMER' && user.role !== 'TRADER')) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(verificationCodes)
        .where(
          and(
            eq(verificationCodes.userId, user.id),
            inArray(verificationCodes.channel, [...PASSWORD_RESET_CHANNELS]),
            isNull(verificationCodes.usedAt),
            gt(verificationCodes.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(verificationCodes.createdAt))
        .limit(1)
        .for('update');

      if (!record) {
        return { ok: false as const, status: 400, error: 'No active reset code found or it has expired. Request a new code.' };
      }
      if (record.attempts >= 5) {
        await tx.update(verificationCodes).set({ usedAt: new Date() }).where(eq(verificationCodes.id, record.id));
        return { ok: false as const, status: 429, error: 'Too many incorrect attempts. Request a new reset code.' };
      }

      let matched = false;
      let invalidateNow = false;
      if (record.channel === 'PASSWORD_RESET_MC' || record.codeHash.startsWith('mc:')) {
        const check = await verifyWhatsAppOtpViaMessageCentral({
          verificationId: record.codeHash.replace(/^mc:/, ''),
          code: parsed.data.code,
          whatsappNumber: record.targetPhone,
        });
        matched = check.verified;
        if (!check.verified && (check.reason === 'EXPIRED' || check.reason === 'ALREADY_USED')) {
          invalidateNow = true;
        }
      } else {
        matched = await verifyPassword(parsed.data.code, record.codeHash);
      }

      if (!matched) {
        const nextAttempts = record.attempts + 1;
        await tx
          .update(verificationCodes)
          .set({ attempts: nextAttempts, ...(invalidateNow || nextAttempts >= 5 ? { usedAt: new Date() } : {}) })
          .where(eq(verificationCodes.id, record.id));
        const left = Math.max(0, 5 - nextAttempts);
        return {
          ok: false as const,
          status: nextAttempts >= 5 ? 429 : 400,
          error: left > 0
            ? `Incorrect reset code. ${left} attempt${left === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Request a new reset code.',
        };
      }

      const now = new Date();
      const newHash = await hashPassword(parsed.data.newPassword);
      await tx.update(verificationCodes).set({ usedAt: now }).where(eq(verificationCodes.id, record.id));
      await tx.update(users).set({ passwordHash: newHash, updatedAt: now }).where(eq(users.id, user.id));
      return { ok: true as const };
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    await logAuditEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'users',
      entityId: user.id,
    });

    res.json({ ok: true, message: 'Your password has been updated. You can sign in now with your new password.' });
  } catch (err) {
    handleRouteError(res, err, 'Password reset failed.');
  }
});

// Head Admin Recovery Key Status, Generation & Assisted Customer/Trader Reset Code
app.get('/api/admin/recovery-key/status', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const envRaw = (process.env['HEAD_ADMIN_RECOVERY_KEY'] || '').trim();
    const envConfigured = envRaw.length >= 12;

    const [latestKeyEvent] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityType, 'head_admin_recovery_key'))
      .orderBy(desc(auditEvents.createdAt))
      .limit(1);

    const keyVal = (latestKeyEvent?.newValue as Record<string, unknown> | null) || null;
    const hasStoredKey = Boolean(keyVal?.keyHash);
    const storedKeyActive = Boolean(hasStoredKey && keyVal?.active === true);

    const recentResetRequests = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityType, 'password_reset_request'))
      .orderBy(desc(auditEvents.createdAt))
      .limit(15);

    res.json({
      envConfigured,
      hasStoredKey,
      storedKeyActive,
      keyHint: typeof keyVal?.keyHint === 'string' ? keyVal.keyHint : null,
      lastRotatedAt: typeof keyVal?.rotatedAt === 'string' ? keyVal.rotatedAt : latestKeyEvent?.createdAt ?? null,
      lastUsedAt: typeof keyVal?.usedAt === 'string' ? keyVal.usedAt : null,
      resetRequests: recentResetRequests.map((r) => {
        const v = (r.newValue as Record<string, unknown> | null) || {};
        return {
          id: r.id,
          userId: r.entityId,
          fullName: String(v.fullName || 'Unknown'),
          role: String(v.role || r.actorRole),
          email: String(v.email || r.actorEmail || ''),
          phone: typeof v.phone === 'string' ? v.phone : null,
          contactNote: typeof v.contactNote === 'string' ? v.contactNote : '',
          createdAt: r.createdAt,
        };
      }),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load recovery key status.');
  }
});

app.post('/api/admin/recovery-key/generate', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const bytes = crypto.randomBytes(8).toString('hex').toUpperCase();
    const formattedKey = `DWADIE-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}`;
    const normalizedKey = normalizeRecoveryKey(formattedKey);
    const keyHash = await hashPassword(normalizedKey);
    const keyHint = bytes.slice(12, 16);
    const rotatedAt = new Date().toISOString();

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'HEAD_ADMIN_RECOVERY_KEY_ROTATED',
      entityType: 'head_admin_recovery_key',
      entityId: actor.userId,
      newValue: { keyHash, keyHint, active: true, rotatedAt },
    });

    res.json({
      ok: true,
      recoveryKey: formattedKey,
      keyHint,
      rotatedAt,
      message: 'Save this recovery key in a safe place now. For security, it will never be shown again.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate recovery key.');
  }
});

app.post('/api/admin/users/issue-reset-code', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = z.object({ identifier: z.string().trim().min(3).max(160) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the customer or trader email, phone number, or Market ID.' });
      return;
    }
    const user = await findMarketplaceUserByIdentifier(parsed.data.identifier);
    if (!user || (user.role !== 'CUSTOMER' && user.role !== 'TRADER')) {
      res.status(404).json({ error: 'No customer or trader account matched that email, phone number, or Market ID.' });
      return;
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await hashPassword(code);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db
      .update(verificationCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationCodes.userId, user.id),
          eq(verificationCodes.channel, 'ADMIN_PASSWORD_RESET'),
          isNull(verificationCodes.usedAt),
        ),
      );

    await db.insert(verificationCodes).values({
      userId: user.id,
      channel: 'ADMIN_PASSWORD_RESET',
      targetPhone: user.whatsappNumber || user.phone || '',
      targetEmail: user.email,
      codeHash,
      expiresAt,
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'ADMIN_ISSUED_PASSWORD_RESET_CODE',
      entityType: 'users',
      entityId: user.id,
      newValue: { targetRole: user.role, targetEmail: user.email, expiresAt: expiresAt.toISOString() },
    });

    res.json({
      ok: true,
      code,
      expiresAt: expiresAt.toISOString(),
      account: {
        fullName: user.fullName,
        role: user.role,
        email: user.email,
        phone: user.whatsappNumber || user.phone || null,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to issue password reset code.');
  }
});

app.post('/api/auth/admin/recover-password', async (req, res) => {
  try {
    const parsed = z.object({
      identifier: z.string().trim().min(3).max(160),
      recoveryKey: z.string().trim().min(8).max(128),
      newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check your inputs and try again.' });
      return;
    }

    const lockoutKey = `admin_recover_id:${parsed.data.identifier.toLowerCase()}`;
    const limit = checkInMemoryAttemptLimit(lockoutKey, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.status(429).json({ error: 'Too many failed recovery attempts. Please wait 15 minutes and try again.' });
      return;
    }

    await ensureDbReady();
    const idLower = parsed.data.identifier.toLowerCase();
    let [user] = await db.select().from(users).where(eq(users.email, idLower)).limit(1);
    if (!user) {
      const [adm] = await db
        .select()
        .from(adminAccounts)
        .where(eq(adminAccounts.staffCode, parsed.data.identifier.toUpperCase()))
        .limit(1);
      if (adm) {
        [user] = await db.select().from(users).where(eq(users.id, adm.userId)).limit(1);
      }
    }

    if (!user || user.role !== 'MAIN_HEAD_ADMIN') {
      recordInMemoryFailure(lockoutKey, 15 * 60 * 1000);
      res.status(401).json({ error: 'Invalid administrator credentials or recovery key.' });
      return;
    }
    const [admAcct] = await db.select().from(adminAccounts).where(eq(adminAccounts.userId, user.id)).limit(1);
    if (!admAcct || !admAcct.active) {
      recordInMemoryFailure(lockoutKey, 15 * 60 * 1000);
      res.status(401).json({ error: 'Invalid administrator credentials or recovery key.' });
      return;
    }

    const normalizedInput = normalizeRecoveryKey(parsed.data.recoveryKey);
    const envRaw = (process.env['HEAD_ADMIN_RECOVERY_KEY'] || '').trim();
    let matchedEnv = false;
    if (envRaw.length >= 12) {
      matchedEnv = timingSafeTextDigestMatch(normalizedInput, normalizeRecoveryKey(envRaw));
    }

    let matchedStored = false;
    let storedHint: string | null = null;
    let storedRotatedAt: string | null = null;
    if (!matchedEnv) {
      const [latestKeyEvent] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityType, 'head_admin_recovery_key'))
        .orderBy(desc(auditEvents.createdAt))
        .limit(1);
      const keyVal = (latestKeyEvent?.newValue as Record<string, unknown> | null) || null;
      if (keyVal?.active === true && typeof keyVal?.keyHash === 'string') {
        matchedStored = await verifyPassword(normalizedInput, keyVal.keyHash);
        storedHint = typeof keyVal.keyHint === 'string' ? keyVal.keyHint : null;
        storedRotatedAt = typeof keyVal.rotatedAt === 'string' ? keyVal.rotatedAt : null;
      }
    }

    if (!matchedEnv && !matchedStored) {
      recordInMemoryFailure(lockoutKey, 15 * 60 * 1000);
      await logAuditEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'MAIN_HEAD_ADMIN',
        action: 'HEAD_ADMIN_RECOVERY_FAILED',
        entityType: 'admin_accounts',
        entityId: admAcct.staffCode,
      });
      res.status(401).json({ error: 'Invalid administrator credentials or recovery key.' });
      return;
    }

    clearInMemoryFailures(lockoutKey);
    const now = new Date();
    const newHash = await hashPassword(parsed.data.newPassword);
    await db.update(users).set({ passwordHash: newHash, updatedAt: now }).where(eq(users.id, user.id));

    if (matchedStored) {
      // Consume single-use DB-stored recovery key so it cannot be replayed
      await logAuditEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'MAIN_HEAD_ADMIN',
        action: 'HEAD_ADMIN_RECOVERY_KEY_USED',
        entityType: 'head_admin_recovery_key',
        entityId: user.id,
        newValue: {
          active: false,
          keyHint: storedHint,
          rotatedAt: storedRotatedAt,
          usedAt: now.toISOString(),
        },
      });
    }

    await logAuditEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'HEAD_ADMIN_PASSWORD_RECOVERED',
      entityType: 'admin_accounts',
      entityId: admAcct.staffCode,
      reason: matchedEnv ? 'Recovered via HEAD_ADMIN_RECOVERY_KEY secret' : 'Recovered via one-time dashboard recovery key',
    });

    res.json({
      ok: true,
      usedOneTimeKey: matchedStored,
      message: matchedStored
        ? 'Password updated! That one-time recovery key has been retired—sign in now and generate a fresh key under Settings.'
        : 'Password updated! You can sign in now with your new Head Admin password.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Head Admin recovery failed.');
  }
});

// Google Sign-In Verification & Portal-Aware Sync
app.post('/api/auth/google-sync', async (req, res) => {
  try {
    const schema = z.object({
      idToken: z.string().min(10),
      portal: z.enum(['MARKETPLACE', 'ADMIN', 'OPS']).default('MARKETPLACE'),
      areaId: z.string().uuid().optional(),
      streetAddress: z.string().max(240).optional(),
      referralCode: z.string().max(40).optional(),
    });
    const body = schema.parse(req.body);
    const decoded = await adminAuth.verifyIdToken(body.idToken);
    if (!decoded.email) {
      res.status(400).json({ error: 'Google account has no email address.' });
      return;
    }

    const email = decoded.email.toLowerCase();
    let [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (body.portal === 'ADMIN') {
      // Allow configured owner email OR existing MAIN_HEAD_ADMIN
      const configuredOwner = process.env['HEAD_ADMIN_EMAIL']?.toLowerCase().trim();
      const headExists = await db
        .select({ id: adminAccounts.id })
        .from(adminAccounts)
        .where(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'))
        .limit(1);

      if (!existingUser) {
        if (headExists.length === 0 || (configuredOwner && configuredOwner === email)) {
          await seedStarterMarketplaceData();
          const [created] = await db
            .insert(users)
            .values({
              firebaseUid: decoded.uid,
              email,
              fullName: decoded.name || email.split('@')[0],
              avatarUrl: decoded.picture || null,
              role: 'MAIN_HEAD_ADMIN',
              status: 'ACTIVE',
            })
            .returning();
          const staffCode = await generateRef('STF-HEAD');
          await db.insert(adminAccounts).values({
            userId: created.id,
            staffCode,
            adminRole: 'MAIN_HEAD_ADMIN',
            active: true,
            lastLoginAt: new Date(),
          });
          existingUser = created;
        } else {
          res.status(403).json({ error: 'This Google account is not authorized as Main Head Admin.' });
          return;
        }
      } else if (existingUser.role !== 'MAIN_HEAD_ADMIN') {
        res.status(403).json({ error: 'This account does not have Main Head Admin privileges.' });
        return;
      }

      const token = signSessionToken({ userId: existingUser.id, role: existingUser.role });
      setSessionCookie(res, token, req);
      res.json({ user: await loadActorByUserId(existingUser.id), sessionToken: token });
      return;
    }

    if (body.portal === 'OPS') {
      if (
        !existingUser ||
        (existingUser.role !== 'COLLECTION_POINT_ADMIN' && existingUser.role !== 'DELIVERY_POINT_ADMIN')
      ) {
        res.status(403).json({ error: 'This Google account is not assigned to a Collection or Delivery Point.' });
        return;
      }
      const token = signSessionToken({ userId: existingUser.id, role: existingUser.role });
      setSessionCookie(res, token, req);
      res.json({ user: await loadActorByUserId(existingUser.id), sessionToken: token });
      return;
    }

    // MARKETPLACE portal
    if (!existingUser) {
      await seedStarterMarketplaceData();
      const [created] = await db
        .insert(users)
        .values({
          firebaseUid: decoded.uid,
          email,
          fullName: decoded.name || email.split('@')[0],
          avatarUrl: decoded.picture || null,
          role: 'CUSTOMER',
          status: 'ACTIVE',
        })
        .returning();

      let loc: Awaited<ReturnType<typeof resolveLocationSnapshotNames>> = null;
      if (body.areaId) {
        loc = await resolveLocationSnapshotNames(body.areaId);
      } else {
        const [firstArea] = await db.select().from(areas).where(eq(areas.active, true)).limit(1);
        if (firstArea) loc = await resolveLocationSnapshotNames(firstArea.id);
      }
      const assignedDp = loc ? await assignBestDeliveryPoint(loc.area.id) : null;
      const marketId = await generateCustomerMarketId(created.fullName);
      const refCode = await generateReferralCode('CR');

      await db.insert(customerProfiles).values({
        userId: created.id,
        marketId,
        countryId: loc?.country.id ?? null,
        regionId: loc?.region.id ?? null,
        cityId: loc?.city.id ?? null,
        areaId: loc?.area.id ?? null,
        streetAddress: body.streetAddress ?? '',
        defaultDeliveryPointId: assignedDp?.id ?? null,
        locationCovered: Boolean(assignedDp),
        referralCode: refCode,
      });

      existingUser = created;
    } else if (!existingUser.firebaseUid) {
      await db.update(users).set({ firebaseUid: decoded.uid }).where(eq(users.id, existingUser.id));
    }

    const token = signSessionToken({ userId: existingUser.id, role: existingUser.role });
    setSessionCookie(res, token, req);
    res.json({ user: await loadActorByUserId(existingUser.id), sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Google sign-in failed.');
  }
});

// Strict allowlist for uploaded profile pictures (JPG/PNG/WebP base64 data URLs only, max ~500 KB)
const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
function validateSafeAvatarDataUrl(input: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (input === undefined || input === null || input === '') return { ok: true, value: null };
  if (typeof input !== 'string') return { ok: false, error: 'Invalid profile picture format.' };
  const match = SAFE_AVATAR_DATA_URL_RE.exec(input.trim());
  if (!match) return { ok: false, error: 'Profile picture must be a JPG, PNG, or WebP image.' };
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes > 500 * 1024) {
    return { ok: false, error: 'Profile picture is too large (max 500 KB after resizing).' };
  }
  return { ok: true, value: input.trim() };
}

// Customer Registration with dynamic location + permanent Market ID (email optional when using WhatsApp)
app.post('/api/auth/register/customer', async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().optional().or(z.literal('')),
      phone: z.string().trim().min(7).max(25),
      password: z.string().min(6).max(128),
      areaId: z.string().uuid(),
      streetAddress: z.string().max(240).optional(),
      referralCode: z.string().max(40).optional(),
      avatarUrl: z.string().max(750_000).nullable().optional(),
    });
    const body = schema.parse(req.body);
    const avatarCheck = validateSafeAvatarDataUrl(body.avatarUrl);
    if (!avatarCheck.ok) {
      res.status(400).json({ error: avatarCheck.error });
      return;
    }
    const normalizedPhone = normalizeWhatsAppNumber(body.phone);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Ghanaian (+233) or international phone number.',
      });
      return;
    }
    const rawEmail = (body.email || '').toLowerCase().trim();
    const email = rawEmail || buildSyntheticWhatsAppEmail(normalizedPhone);
    await ensureDbReady();

    const exists = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (exists.length > 0) {
      res.status(409).json({
        error: rawEmail
          ? 'An account with this email already exists.'
          : 'An account with this phone number already exists.',
      });
      return;
    }
    const existingPhone = await findUserByPhoneOrWhatsApp(normalizedPhone);
    if (existingPhone) {
      res.status(409).json({ error: 'An account with this phone number already exists.' });
      return;
    }

    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc || !loc.area.active) {
      res.status(400).json({ error: 'Selected area is invalid or currently inactive.' });
      return;
    }

    let referrerCustomer: { id: string; userId: string } | null = null;
    let referredByManagerId: string | null = null;
    if (body.referralCode && body.referralCode.trim()) {
      const cleanRef = body.referralCode.trim().toUpperCase();
      const [found] = await db
        .select({ id: customerProfiles.id, userId: customerProfiles.userId })
        .from(customerProfiles)
        .where(eq(customerProfiles.referralCode, cleanRef))
        .limit(1);
      if (found) {
        referrerCustomer = found;
      } else {
        const [mgr] = await db
          .select({ id: adminAccounts.id })
          .from(adminAccounts)
          .where(
            and(
              eq(adminAccounts.referralCode, cleanRef),
              eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'),
              eq(adminAccounts.active, true),
            ),
          )
          .limit(1);
        if (mgr) referredByManagerId = mgr.id;
      }
    }

    const assignedDp = await assignBestDeliveryPoint(loc.area.id);
    const marketId = await generateCustomerMarketId(body.fullName);
    const referralCode = await generateReferralCode('CR');
    const passwordHash = await hashPassword(body.password);
    const settings = referrerCustomer ? await getSettings() : null;

    const createdUser = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email,
          phone: normalizedPhone,
          whatsappNumber: normalizedPhone,
          fullName: body.fullName.trim(),
          avatarUrl: avatarCheck.value,
          role: 'CUSTOMER',
          status: 'ACTIVE',
          passwordHash,
        })
        .returning();

      await tx.insert(customerProfiles).values({
        userId: u.id,
        marketId,
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        streetAddress: body.streetAddress?.trim() ?? '',
        defaultDeliveryPointId: assignedDp?.id ?? null,
        locationCovered: Boolean(assignedDp),
        referralCode,
        referredByCustomerId: referrerCustomer?.id ?? null,
        referredByManagerId,
      });

      if (referrerCustomer && settings) {
        await tx.insert(referralRewards).values({
          programType: 'CUSTOMER',
          referrerUserId: referrerCustomer.userId,
          referredUserId: u.id,
          rewardAmount: settings.customerReferralReward,
          status: 'PENDING',
        });
      }

      await tx.insert(notifications).values({
        userId: u.id,
        title: 'Welcome to the marketplace',
        message: assignedDp
          ? `Your permanent Market ID is ${marketId}. Default delivery point assigned: ${assignedDp.name} (${assignedDp.deliveryCode}).`
          : `Your permanent Market ID is ${marketId}. Your area does not yet have a registered delivery point — orders will kindly use Special Delivery while our office works to open a Delivery Point near you soon. You can update your location anytime in your account.`,
        linkPath: '/account',
      });

      return u;
    });

    const token = signSessionToken({ userId: createdUser.id, role: 'CUSTOMER' });
    setSessionCookie(res, token, req);
    res.status(201).json({
      user: await loadActorByUserId(createdUser.id),
      sessionToken: token,
      assignedDeliveryPoint: assignedDp,
      specialDeliveryNotice: assignedDp
        ? null
        : 'Your selected area does not yet have a registered delivery point. Orders will kindly use Special Delivery while our office works to provide a Delivery Point soon. You can update your location anytime.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Customer registration failed.');
  }
});

// Trader Registration (Enters PENDING_VERIFICATION; email optional when using WhatsApp)
app.post('/api/auth/register/trader', async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().optional().or(z.literal('')),
      phone: z.string().trim().min(7).max(25),
      password: z.string().min(6).max(128),
      businessName: z.string().trim().min(2).max(140),
      description: z.string().max(600).optional(),
      categoryId: z.string().uuid().optional(),
      areaId: z.string().uuid(),
      marketLocation: z.string().min(2).max(80),
      marketCorner: z.string().min(2).max(120),
      businessAddress: z.string().min(3).max(240),
      idDocumentRef: z.string().max(120).optional(),
      businessRegRef: z.string().max(120).optional(),
      referralCode: z.string().max(40).optional(),
      avatarUrl: z.string().max(750_000).nullable().optional(),
    });
    const body = schema.parse(req.body);
    const avatarCheck = validateSafeAvatarDataUrl(body.avatarUrl);
    if (!avatarCheck.ok) {
      res.status(400).json({ error: avatarCheck.error });
      return;
    }
    const normalizedPhone = normalizeWhatsAppNumber(body.phone);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Ghanaian (+233) or international phone number.',
      });
      return;
    }
    const rawEmail = (body.email || '').toLowerCase().trim();
    const email = rawEmail || buildSyntheticWhatsAppEmail(normalizedPhone);
    await ensureDbReady();

    const exists = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (exists.length > 0) {
      res.status(409).json({
        error: rawEmail
          ? 'An account with this email already exists.'
          : 'An account with this phone number already exists.',
      });
      return;
    }
    const existingPhone = await findUserByPhoneOrWhatsApp(normalizedPhone);
    if (existingPhone) {
      res.status(409).json({ error: 'An account with this phone number already exists.' });
      return;
    }

    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc) {
      res.status(400).json({ error: 'Selected business area is invalid.' });
      return;
    }

    let referrerTrader: { id: string; userId: string } | null = null;
    let referredByManagerId: string | null = null;
    if (body.referralCode && body.referralCode.trim()) {
      const cleanRef = body.referralCode.trim().toUpperCase();
      const [found] = await db
        .select({ id: traderProfiles.id, userId: traderProfiles.userId })
        .from(traderProfiles)
        .where(eq(traderProfiles.referralCode, cleanRef))
        .limit(1);
      if (found) {
        referrerTrader = found;
      } else {
        const [mgr] = await db
          .select({ id: adminAccounts.id })
          .from(adminAccounts)
          .where(
            and(
              eq(adminAccounts.referralCode, cleanRef),
              eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'),
              eq(adminAccounts.active, true),
            ),
          )
          .limit(1);
        if (mgr) referredByManagerId = mgr.id;
      }
    }

    const marketLocation = body.marketLocation.trim();
    const marketCorner = body.marketCorner.trim();
    const marketId = await generateTraderMarketId(body.businessName);
    const pickupTag = await generateTraderPickupTag(body.businessName, marketLocation);
    const referralCode = await generateReferralCode('TR');
    const passwordHash = await hashPassword(body.password);
    const settings = referrerTrader ? await getSettings() : null;

    const createdUser = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email,
          phone: normalizedPhone,
          whatsappNumber: normalizedPhone,
          fullName: body.fullName.trim(),
          avatarUrl: avatarCheck.value,
          role: 'TRADER',
          status: 'ACTIVE',
          passwordHash,
        })
        .returning();

      await insertTraderProfileSafe(tx, {
        userId: u.id,
        marketId,
        marketLocation,
        marketCorner,
        pickupTag,
        businessName: body.businessName.trim(),
        description: body.description?.trim() ?? '',
        logoUrl: avatarCheck.value,
        categoryId: body.categoryId ?? null,
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        businessAddress: body.businessAddress.trim(),
        idDocumentRef: body.idDocumentRef?.trim() ?? null,
        businessRegRef: body.businessRegRef?.trim() ?? null,
        verificationStatus: 'PENDING_VERIFICATION',
        subscriptionStatus: 'PENDING',
        referralCode,
        referredByTraderId: referrerTrader?.id ?? null,
        referredByManagerId,
      });

      if (referrerTrader && settings) {
        await tx.insert(referralRewards).values({
          programType: 'TRADER',
          referrerUserId: referrerTrader.userId,
          referredUserId: u.id,
          rewardAmount: settings.traderReferralReward,
          status: 'PENDING',
        });
      }

      return u;
    });

    const token = signSessionToken({ userId: createdUser.id, role: 'TRADER' });
    setSessionCookie(res, token, req);
    res.status(201).json({ user: await loadActorByUserId(createdUser.id), sessionToken: token });
  } catch (err) {
    handleRouteError(res, err, 'Trader registration failed.');
  }
});

app.post('/api/account/avatar', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      avatarUrl: z.string().max(750_000).nullable(),
    });
    const body = schema.parse(req.body ?? {});
    const check = validateSafeAvatarDataUrl(body.avatarUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const userId = req.actor!.userId;
    await db
      .update(users)
      .set({ avatarUrl: check.value, updatedAt: new Date() })
      .where(eq(users.id, userId));

    if (req.actor!.role === 'TRADER') {
      await db
        .update(traderProfiles)
        .set({ logoUrl: check.value, updatedAt: new Date() })
        .where(eq(traderProfiles.userId, userId));
    }

    const updated = await loadActorByUserId(userId);
    res.json({ user: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update profile picture.');
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.post('/api/auth/delete-account', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      confirmation: z.literal('DELETE'),
    });
    schema.parse(req.body ?? {});

    const actor = req.actor!;
    if (actor.role === 'MAIN_HEAD_ADMIN') {
      res.status(403).json({ error: 'Head Admin accounts cannot be self-deleted.' });
      return;
    }

    const terminalStatuses = ['DELIVERY_COMPLETED', 'CANCELLED', 'REFUNDED', 'REJECTED', 'EXPIRED'];

    if (actor.customerProfile) {
      const openCustomerOrders = await db
        .select({ id: parentOrders.id })
        .from(parentOrders)
        .where(
          and(
            eq(parentOrders.customerId, actor.customerProfile.id),
            notInArray(parentOrders.status, terminalStatuses),
          ),
        )
        .limit(1);
      if (openCustomerOrders.length > 0) {
        res.status(409).json({
          error: 'Please wait for your active orders to be completed or resolved before deleting your account.',
        });
        return;
      }
    }

    if (actor.traderProfile) {
      const openTraderOrders = await db
        .select({ id: traderSubOrders.id })
        .from(traderSubOrders)
        .where(
          and(
            eq(traderSubOrders.traderId, actor.traderProfile.id),
            notInArray(traderSubOrders.status, terminalStatuses),
          ),
        )
        .limit(1);
      if (openTraderOrders.length > 0) {
        res.status(409).json({
          error: 'Please complete or resolve all active shop orders before deleting your account.',
        });
        return;
      }
    }

    const anonymizedEmail = `deleted-${actor.userId}@deleted.dwadie.local`;
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          fullName: 'Deleted User',
          email: anonymizedEmail,
          phone: null,
          whatsappNumber: null,
          whatsappVerified: false,
          whatsappVerifiedAt: null,
          avatarUrl: null,
          firebaseUid: null,
          passwordHash: null,
          status: 'DELETED',
          updatedAt: new Date(),
        })
        .where(eq(users.id, actor.userId));

      if (actor.traderProfile) {
        await tx
          .update(traderProfiles)
          .set({
            isOnline: false,
            isLive: false,
            verificationStatus: 'SUSPENDED',
            description: '',
            businessAddress: '',
            idDocumentRef: null,
            businessRegRef: null,
            updatedAt: new Date(),
          })
          .where(eq(traderProfiles.id, actor.traderProfile.id));

        await tx
          .update(products)
          .set({ available: false, updatedAt: new Date() })
          .where(eq(products.traderId, actor.traderProfile.id));

        await tx
          .update(liveSessions)
          .set({ status: 'ENDED', endedAt: new Date() })
          .where(
            and(
              eq(liveSessions.traderId, actor.traderProfile.id),
              eq(liveSessions.status, 'LIVE'),
            ),
          );
      }

      if (actor.customerProfile) {
        await tx
          .update(customerProfiles)
          .set({
            streetAddress: '',
            gpsLat: null,
            gpsLng: null,
            updatedAt: new Date(),
          })
          .where(eq(customerProfiles.id, actor.customerProfile.id));
      }
    });

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: 'deleted@dwadie.local',
      actorRole: actor.role,
      action: 'ACCOUNT_DELETED',
      entityType: 'USER',
      entityId: actor.userId,
      reason: 'User completed in-app account deletion request.',
    });

    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Could not delete account right now.');
  }
});

// ── WhatsApp Number Activation (Message Central primary, Novu fallback) ──────
app.get('/api/auth/whatsapp/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const otpSettings = await getSettings();
    const smsOtpEnabled = Boolean(otpSettings.smsOtpEnabled);
    const whatsappOtpEnabled = Boolean(otpSettings.whatsappOtpEnabled);
    const otpVerificationRequired = smsOtpEnabled || whatsappOtpEnabled;
    const providerStatus = getWhatsAppOtpProviderStatus();
    const [u] = await db
      .select({
        whatsappNumber: users.whatsappNumber,
        whatsappVerified: users.whatsappVerified,
        whatsappVerifiedAt: users.whatsappVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, actor.userId))
      .limit(1);

    res.json({
      whatsappNumber: u?.whatsappNumber ?? null,
      whatsappVerified: Boolean(u?.whatsappVerified),
      whatsappVerifiedAt: u?.whatsappVerifiedAt ?? null,
      smsOtpEnabled,
      whatsappOtpEnabled,
      otpVerificationRequired,
      paused: !otpVerificationRequired,
      provider: providerStatus.provider,
      configured: providerStatus.configured,
      infobipConfigured: providerStatus.infobipConfigured,
      smsFallbackConfigured: providerStatus.smsFallbackConfigured,
      messageCentralConfigured: providerStatus.messageCentralConfigured,
      novuConfigured: providerStatus.novuConfigured,
      senderConfigured: providerStatus.senderConfigured,
      senderRegionHint: providerStatus.senderRegionHint,
      supportedRecipients: providerStatus.supportedRecipients,
      workflowId: providerStatus.workflowId,
      missingEnv: providerStatus.missingEnv,
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not load SMS verification status.');
  }
});

app.post('/api/auth/whatsapp/send-code', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const schema = z.object({
      whatsappNumber: z.string().min(6).max(30),
      countryCode: z.string().regex(/^\+?\d{1,3}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid Ghanaian (+233) or international phone number.' });
      return;
    }

    const normalized = normalizeWhatsAppNumber(parsed.data.whatsappNumber, parsed.data.countryCode);
    if (!normalized) {
      res.status(400).json({
        error: 'Enter a valid phone number (e.g. 0241234567, +233241234567, or an international +countrycode number).',
      });
      return;
    }

    const otpSettings = await getSettings();
    const smsEnabled = Boolean(otpSettings.smsOtpEnabled);
    const whatsappEnabled = Boolean(otpSettings.whatsappOtpEnabled);
    if (!smsEnabled && !whatsappEnabled) {
      res.status(503).json({
        error: 'Phone verification code is not required right now.',
        configured: false,
        provider: 'INFOBIP',
      });
      return;
    }

    const providerStatus = getWhatsAppOtpProviderStatus();
    if (!providerStatus.configured) {
      res.status(503).json({
        error: `Infobip Messaging Center is not configured yet. Add ${providerStatus.missingEnv.join(', ')} in your server environment variables (from portal.infobip.com) to deliver verification codes to Ghanaian (+233) and international numbers.`,
        configured: false,
        provider: 'INFOBIP',
        infobipConfigured: false,
        novuConfigured: false,
        messageCentralConfigured: false,
        missingEnv: providerStatus.missingEnv,
      });
      return;
    }

    // 60-second cooldown between OTP requests per user across WhatsApp/SMS channels
    const [latest] = await db
      .select({ createdAt: verificationCodes.createdAt })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.userId, actor.userId),
          inArray(verificationCodes.channel, ['WHATSAPP_INFOBIP', 'WHATSAPP_WA_NOW', 'WHATSAPP_MESSAGE_CENTRAL', 'WHATSAPP_NOVU']),
        ),
      )
      .orderBy(desc(verificationCodes.createdAt))
      .limit(1);

    if (latest) {
      const elapsedMs = Date.now() - new Date(latest.createdAt).getTime();
      if (elapsedMs < 60_000) {
        const retryAfterSeconds = Math.ceil((60_000 - elapsedMs) / 1000);
        res.status(429).json({
          error: `Please wait ${retryAfterSeconds}s before requesting another code.`,
          retryAfterSeconds,
        });
        return;
      }
    }

    const expiresInMinutes = 10;
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

    // Invalidate any older unused WhatsApp OTP records for this user
    await db
      .update(verificationCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationCodes.userId, actor.userId),
          inArray(verificationCodes.channel, ['WHATSAPP_INFOBIP', 'WHATSAPP_WA_NOW', 'WHATSAPP_MESSAGE_CENTRAL', 'WHATSAPP_NOVU']),
          isNull(verificationCodes.usedAt),
        ),
      );

    if (providerStatus.provider === 'INFOBIP') {
      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const codeHash = await hashPassword(otpCode);

      const [created] = await db
        .insert(verificationCodes)
        .values({
          userId: actor.userId,
          channel: 'WHATSAPP_INFOBIP',
          targetPhone: normalized,
          targetEmail: actor.email,
          codeHash,
          expiresAt,
        })
        .returning({ id: verificationCodes.id });

      const delivery = await sendOtpViaInfobip({
        whatsappNumber: normalized,
        countryCode: parsed.data.countryCode,
        otpCode,
        expiresInMinutes,
        channels: { sms: smsEnabled, whatsapp: whatsappEnabled },
      });

      if (!delivery.sent) {
        await db
          .update(verificationCodes)
          .set({ usedAt: new Date() })
          .where(eq(verificationCodes.id, created.id));
        res.status(delivery.configured ? 502 : 503).json({
          error: delivery.message || 'Could not send the verification code via Infobip.',
          configured: delivery.configured,
          provider: 'INFOBIP',
          infobipConfigured: delivery.configured,
        });
        return;
      }

      const deliveredViaLabel = delivery.channelUsed === 'WHATSAPP' ? 'WhatsApp' : 'SMS';

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'WHATSAPP_OTP_SENT_INFOBIP',
        entityType: 'USER',
        entityId: actor.userId,
        newValue: {
          whatsappNumber: normalized,
          provider: 'INFOBIP',
          channelUsed: delivery.channelUsed ?? 'SMS',
          recipientCountryCode: delivery.recipientCountryCode,
          messageId: delivery.messageId ?? null,
        },
      });

      res.json({
        ok: true,
        provider: 'INFOBIP',
        channelUsed: delivery.channelUsed ?? 'SMS',
        whatsappNumber: normalized,
        expiresInMinutes,
        retryAfterSeconds: 60,
        message: `A 6-digit verification code has been sent via ${deliveredViaLabel} to ${normalized}.`,
      });
      return;
    }

    // Fallback: Novu WhatsApp OTP
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await hashPassword(otpCode);

    const [created] = await db
      .insert(verificationCodes)
      .values({
        userId: actor.userId,
        channel: 'WHATSAPP_NOVU',
        targetPhone: normalized,
        targetEmail: actor.email,
        codeHash,
        expiresAt,
      })
      .returning({ id: verificationCodes.id });

    const delivery = await sendWhatsAppOtpViaNovu({
      subscriberId: actor.userId,
      whatsappNumber: normalized,
      email: actor.email,
      fullName: actor.fullName,
      otpCode,
      expiresInMinutes,
    });

    if (!delivery.sent) {
      await db
        .update(verificationCodes)
        .set({ usedAt: new Date() })
        .where(eq(verificationCodes.id, created.id));
      res.status(delivery.configured ? 502 : 503).json({
        error: delivery.message || 'Could not send the verification code via SMS.',
        configured: delivery.configured,
        provider: 'NOVU',
        novuConfigured: delivery.configured,
      });
      return;
    }

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WHATSAPP_OTP_SENT_NOVU',
      entityType: 'USER',
      entityId: actor.userId,
      newValue: { whatsappNumber: normalized, provider: 'NOVU' },
    });

    res.json({
      ok: true,
      provider: 'NOVU',
      whatsappNumber: normalized,
      expiresInMinutes,
      retryAfterSeconds: 60,
      message: `A 6-digit verification code has been sent via SMS to ${normalized}.`,
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not send SMS verification code.');
  }
});

app.post('/api/auth/whatsapp/verify-code', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const schema = z.object({
      code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit SMS code sent to your phone.'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit code.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(verificationCodes)
        .where(
          and(
            eq(verificationCodes.userId, actor.userId),
            inArray(verificationCodes.channel, ['WHATSAPP_INFOBIP', 'WHATSAPP_WA_NOW', 'WHATSAPP_MESSAGE_CENTRAL', 'WHATSAPP_NOVU']),
            isNull(verificationCodes.usedAt),
            gt(verificationCodes.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(verificationCodes.createdAt))
        .limit(1)
        .for('update');

      if (!record) {
        return { ok: false as const, status: 400, error: 'No active code found or it has expired. Request a new code.' };
      }

      if (record.attempts >= 5) {
        await tx
          .update(verificationCodes)
          .set({ usedAt: new Date() })
          .where(eq(verificationCodes.id, record.id));
        return { ok: false as const, status: 429, error: 'Too many incorrect attempts. Request a new code.' };
      }

      const isMessageCentral = record.channel === 'WHATSAPP_MESSAGE_CENTRAL' || record.codeHash.startsWith('mc:');
      let matched = false;
      let providerErrorMsg: string | undefined;
      let invalidateNow = false;

      if (isMessageCentral) {
        const verificationId = record.codeHash.replace(/^mc:/, '');
        const check = await verifyWhatsAppOtpViaMessageCentral({
          verificationId,
          code: parsed.data.code,
          whatsappNumber: record.targetPhone,
        });
        matched = check.verified;
        if (!check.verified) {
          providerErrorMsg = check.message;
          if (check.reason === 'EXPIRED' || check.reason === 'ALREADY_USED') {
            invalidateNow = true;
          }
          if (check.reason === 'PROVIDER_ERROR') {
            return {
              ok: false as const,
              status: 502,
              error: check.message || 'Unable to reach Message Central to verify your code right now.',
            };
          }
        }
      } else {
        matched = await verifyPassword(parsed.data.code, record.codeHash);
      }

      if (!matched) {
        const nextAttempts = record.attempts + 1;
        const shouldClose = invalidateNow || nextAttempts >= 5;
        await tx
          .update(verificationCodes)
          .set({
            attempts: nextAttempts,
            ...(shouldClose ? { usedAt: new Date() } : {}),
          })
          .where(eq(verificationCodes.id, record.id));
        if (invalidateNow) {
          return {
            ok: false as const,
            status: 400,
            error: providerErrorMsg || 'Verification code has expired. Request a new code.',
          };
        }
        const left = Math.max(0, 5 - nextAttempts);
        return {
          ok: false as const,
          status: nextAttempts >= 5 ? 429 : 400,
          error:
            left > 0
              ? `${providerErrorMsg || 'Incorrect code.'} ${left} attempt${left === 1 ? '' : 's'} remaining.`
              : 'Too many incorrect attempts. Request a new code.',
        };
      }

      const now = new Date();
      await tx
        .update(verificationCodes)
        .set({ usedAt: now })
        .where(eq(verificationCodes.id, record.id));

      await tx
        .update(users)
        .set({
          whatsappNumber: record.targetPhone,
          whatsappVerified: true,
          whatsappVerifiedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, actor.userId));

      return {
        ok: true as const,
        whatsappNumber: record.targetPhone,
        verifiedAt: now.toISOString(),
        provider:
          record.channel === 'WHATSAPP_INFOBIP'
            ? 'INFOBIP'
            : isMessageCentral
              ? 'MESSAGE_CENTRAL'
              : 'NOVU',
      };
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WHATSAPP_VERIFIED',
      entityType: 'USER',
      entityId: actor.userId,
      newValue: { whatsappNumber: result.whatsappNumber, provider: result.provider },
    });

    res.json({
      verified: true,
      provider: result.provider,
      whatsappNumber: result.whatsappNumber,
      whatsappVerifiedAt: result.verifiedAt,
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not verify SMS code.');
  }
});

// ── Customer Marketplace & Storefront Endpoints ──────────────────────────────
app.get('/api/marketplace/home', async (req, res) => {
  try {
    const regionId = typeof req.query.regionId === 'string' && req.query.regionId ? req.query.regionId : null;
    const cityId = typeof req.query.cityId === 'string' && req.query.cityId ? req.query.cityId : null;
    const areaId = typeof req.query.areaId === 'string' && req.query.areaId ? req.query.areaId : null;
    const scope = req.query.scope === 'all' ? 'all' : 'location';
    const categoryId = typeof req.query.categoryId === 'string' && req.query.categoryId ? req.query.categoryId : null;
    const subcategory = typeof req.query.subcategory === 'string' && req.query.subcategory ? req.query.subcategory : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const listingType = typeof req.query.listingType === 'string' ? req.query.listingType.toUpperCase() : 'ALL';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
    const availableOnly = req.query.availableOnly === 'true' || req.query.availableOnly === '1';
    const liveOnly = req.query.liveOnly === 'true' || req.query.liveOnly === '1';

    const {
      settings,
      allCategories,
      approvedTraders,
      allProducts,
      activeLives,
      allRegions,
      allCities,
      allAreas,
      recentSubs,
      subItems,
      livePartRows,
      activeSponsorAds,
    } = await loadMarketplaceSnapshot();

    const regionMap = new Map(allRegions.map((r) => [r.id, r]));
    const cityMap = new Map(allCities.map((c) => [c.id, c]));
    const areaMap = new Map(allAreas.map((a) => [a.id, a]));
    const categoryMap = new Map(allCategories.map((c) => [c.id, c]));

    // Strictly derive LIVE status from active live_sessions (status === 'LIVE')
    const liveSessionByTraderId = new Map<string, (typeof activeLives)[number]>();
    for (const s of activeLives) {
      if (!liveSessionByTraderId.has(s.traderId)) {
        liveSessionByTraderId.set(s.traderId, s);
      }
    }

    const tradersWithState = approvedTraders.map((t) => {
      const liveSession = liveSessionByTraderId.get(t.id) ?? null;
      return {
        ...t,
        isLive: Boolean(liveSession),
        liveSessionId: liveSession?.id ?? null,
        liveSessionTitle: liveSession?.title ?? null,
        liveViewerCount: liveSession?.viewerCount ?? 0,
        categoryName: t.categoryId ? categoryMap.get(t.categoryId)?.name ?? '' : '',
        regionName: t.regionId ? regionMap.get(t.regionId)?.name ?? '' : '',
        cityName: t.cityId ? cityMap.get(t.cityId)?.name ?? '' : '',
        areaName: t.areaId ? areaMap.get(t.areaId)?.name ?? '' : '',
        subscriptionState: computeTraderSubscriptionState(t, settings),
      };
    });

    const traderMap = new Map(tradersWithState.map((t) => [t.id, t]));
    const productCatById = new Map<string, string>();
    for (const p of allProducts) {
      if (p.categoryId) productCatById.set(p.id, p.categoryId);
    }

    const matchesLocation = (t: (typeof tradersWithState)[number] | undefined) => {
      if (!t) return false;
      if (scope === 'all') return true;
      if (areaId) return t.areaId === areaId;
      if (cityId) return t.cityId === cityId;
      if (regionId) return t.regionId === regionId;
      return true;
    };

    const locationTraders = tradersWithState.filter(matchesLocation);
    const locationTraderIds = new Set(locationTraders.map((t) => t.id));

    // Compute location-scoped real product, trader & live-streaming trader counts for every category
    const productCountByCat = new Map<string, number>();
    const traderSetByCat = new Map<string, Set<string>>();
    const liveTraderSetByCat = new Map<string, Set<string>>();
    const allLiveTraderSetByCat = new Map<string, Set<string>>();

    const addCatLive = (catId: string, traderId: string, isScoped: boolean) => {
      if (!allLiveTraderSetByCat.has(catId)) allLiveTraderSetByCat.set(catId, new Set());
      allLiveTraderSetByCat.get(catId)!.add(traderId);
      if (isScoped) {
        if (!liveTraderSetByCat.has(catId)) liveTraderSetByCat.set(catId, new Set());
        liveTraderSetByCat.get(catId)!.add(traderId);
      }
    };

    for (const t of tradersWithState) {
      if (!t.categoryId) continue;
      const isScoped = locationTraderIds.has(t.id);
      if (isScoped) {
        if (!traderSetByCat.has(t.categoryId)) traderSetByCat.set(t.categoryId, new Set());
        traderSetByCat.get(t.categoryId)!.add(t.id);
      }
      if (t.isLive) {
        addCatLive(t.categoryId, t.id, isScoped);
      }
    }
    for (const p of allProducts) {
      if (!p.available || !p.categoryId) continue;
      const isScoped = locationTraderIds.has(p.traderId);
      if (isScoped) {
        productCountByCat.set(p.categoryId, (productCountByCat.get(p.categoryId) ?? 0) + 1);
        if (!traderSetByCat.has(p.categoryId)) traderSetByCat.set(p.categoryId, new Set());
        traderSetByCat.get(p.categoryId)!.add(p.traderId);
      }
      const tr = traderMap.get(p.traderId);
      if (tr?.isLive) {
        addCatLive(p.categoryId, p.traderId, isScoped);
      }
    }
    // Also reflect a live trader under the category of their featured live product (if set)
    for (const s of activeLives) {
      if (!s.activeProductId) continue;
      const activeCat = productCatById.get(s.activeProductId);
      if (!activeCat) continue;
      const isScoped = locationTraderIds.has(s.traderId);
      if (isScoped) {
        if (!traderSetByCat.has(activeCat)) traderSetByCat.set(activeCat, new Set());
        traderSetByCat.get(activeCat)!.add(s.traderId);
      }
      addCatLive(activeCat, s.traderId, isScoped);
    }

    const categoriesWithCounts = allCategories.map((c) => {
      const scopedLiveIds = liveTraderSetByCat.get(c.id) ?? new Set<string>();
      const allLiveIds = allLiveTraderSetByCat.get(c.id) ?? new Set<string>();
      let otherLiveCount = 0;
      if (scope !== 'all') {
        for (const id of allLiveIds) {
          if (!scopedLiveIds.has(id)) otherLiveCount += 1;
        }
      }
      const liveTraders = Array.from(scopedLiveIds)
        .map((id) => {
          const tr = traderMap.get(id);
          if (!tr || !tr.isLive || !tr.liveSessionId) return null;
          return {
            id: tr.id,
            businessName: tr.businessName,
            liveSessionId: tr.liveSessionId,
            liveSessionTitle: tr.liveSessionTitle ?? '',
            liveViewerCount: tr.liveViewerCount ?? 0,
            cityName: tr.cityName ?? '',
            regionName: tr.regionName ?? '',
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => b.liveViewerCount - a.liveViewerCount);
      return {
        ...c,
        imageUrl: resolveCategoryImageUrl(c.slug, c.imageUrl),
        productCount: productCountByCat.get(c.id) ?? 0,
        traderCount: traderSetByCat.get(c.id)?.size ?? 0,
        liveTraderCount: liveTraders.length,
        otherRegionsLiveTraderCount: otherLiveCount,
        liveTraders,
      };
    });

    // Product counts per trader (for trader cards)
    const productCountByTrader = new Map<string, number>();
    for (const p of allProducts) {
      if (!p.available) continue;
      productCountByTrader.set(p.traderId, (productCountByTrader.get(p.traderId) ?? 0) + 1);
    }

    // Filter products
    let filteredProducts = allProducts
      .map((p) => {
        const trader = traderMap.get(p.traderId);
        return {
          ...p,
          categoryName: p.categoryId ? categoryMap.get(p.categoryId)?.name ?? '' : '',
          traderName: trader?.businessName ?? '',
          traderMarketId: trader?.marketId ?? '',
          traderLogoUrl: trader?.logoUrl ?? null,
          traderLive: trader?.isLive ?? false,
          traderIsLive: trader?.isLive ?? false,
          traderOnline: trader?.isOnline ?? false,
          traderRestricted: trader?.subscriptionState?.isRestricted ?? false,
          traderOperatingHours: trader?.operatingHours ?? null,
          traderMarketLocation: trader?.marketLocation ?? null,
          traderRatingAvg: trader?.ratingAvg ?? '0.00',
          liveSessionId: trader?.liveSessionId ?? null,
          regionId: trader?.regionId ?? null,
          regionName: trader?.regionName ?? '',
          cityId: trader?.cityId ?? null,
          cityName: trader?.cityName ?? '',
          areaId: trader?.areaId ?? null,
          areaName: trader?.areaName ?? '',
        };
      })
      .filter((p) => {
        const trader = traderMap.get(p.traderId);
        if (!matchesLocation(trader)) return false;
        if (availableOnly && (!p.available || p.stockQty <= 0)) return false;
        if (!availableOnly && !p.available) return false;
        if (liveOnly && !p.traderIsLive) return false;
        if (categoryId && p.categoryId !== categoryId) return false;
        if (subcategory && (p.subcategory ?? '').toLowerCase() !== subcategory.toLowerCase()) return false;
        if (listingType === 'WHOLESALE' && p.listingType !== 'WHOLESALE' && p.listingType !== 'BOTH') return false;
        if (listingType === 'RETAIL' && p.listingType !== 'RETAIL' && p.listingType !== 'BOTH') return false;
        if (q) {
          const hay = [
            p.name,
            p.description,
            p.brand,
            p.categoryName,
            p.subcategory,
            p.traderName,
            p.regionName,
            p.cityName,
            p.areaName,
          ].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    // Sort products
    if (sort === 'price_asc') {
      filteredProducts.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sort === 'price_desc') {
      filteredProducts.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sort === 'live') {
      filteredProducts.sort((a, b) => Number(b.traderIsLive) - Number(a.traderIsLive) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else if (sort === 'featured') {
      filteredProducts.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || Number(b.traderIsLive) - Number(a.traderIsLive) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else {
      filteredProducts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    // Filter traders by location + category + search + liveOnly
    const filteredTraders = locationTraders
      .map((t) => ({ ...t, productCount: productCountByTrader.get(t.id) ?? 0 }))
      .filter((t) => {
        if (liveOnly && !t.isLive) return false;
        if (categoryId) {
          const hasCatProduct = allProducts.some((p) => p.traderId === t.id && p.available && p.categoryId === categoryId);
          const liveSess = liveSessionByTraderId.get(t.id);
          const hasActiveLiveCatProduct = Boolean(liveSess?.activeProductId && productCatById.get(liveSess.activeProductId) === categoryId);
          if (t.categoryId !== categoryId && !hasCatProduct && !hasActiveLiveCatProduct) return false;
        }
        if (q) {
          const hay = [t.businessName, t.description, t.categoryName, t.regionName, t.cityName, t.areaName, t.marketLocation].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isLive) - Number(a.isLive) || (b.completedSalesCount ?? 0) - (a.completedSalesCount ?? 0));

    // Strictly active LIVE sessions (filtered to selected location unless scope=all)
    const scopedLiveSessions = activeLives
      .map((s) => ({
        ...s,
        trader: traderMap.get(s.traderId) ?? null,
      }))
      .filter((s) => s.trader && matchesLocation(s.trader));

    const activeSessionIds = new Set(activeLives.map((s) => s.id));
    const onlineCustomersCount = new Set(
      livePartRows.filter((p) => activeSessionIds.has(p.sessionId)).map((p) => p.userId),
    ).size;

    const recentActivity = recentSubs.map((s) => {
      const items = subItems.filter((it) => it.subOrderId === s.id);
      const first = items[0];
      return {
        id: s.id,
        customerMarketId: s.customerMarketId,
        traderId: s.traderId,
        traderBusinessName: traderMap.get(s.traderId)?.businessName ?? s.traderMarketId,
        productSummary: first
          ? `${first.quantity}× ${first.productName}${items.length > 1 ? ` +${items.length - 1} more` : ''}`
          : 'Marketplace order',
        status: s.status,
        createdAt: s.createdAt,
      };
    });

    res.json({
      settings,
      categories: categoriesWithCounts,
      traders: filteredTraders,
      products: filteredProducts,
      liveSessions: scopedLiveSessions,
      allLiveSessionsCount: activeLives.length,
      sponsorAds: activeSponsorAds,
      onlineCustomersCount,
      recentActivity,
      appliedFilter: { regionId, cityId, areaId, scope, categoryId, subcategory, q, listingType, sort, availableOnly, liveOnly },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load marketplace home.');
  }
});

// Single Product Detail Endpoint (Full PDP + gallery + trader + live status)
app.get('/api/products/:id', async (req, res) => {
  try {
    const [product] = await db.select().from(products).where(eq(products.id, req.params.id)).limit(1);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const [trader, catRows, liveRows, relatedRows] = await Promise.all([
      loadTraderByIdSafe(product.traderId),
      product.categoryId ? db.select().from(categories).where(eq(categories.id, product.categoryId)).limit(1) : Promise.resolve([]),
      loadLiveSessionsByTraderSafe(product.traderId, 1),
      db.select().from(products).where(and(eq(products.traderId, product.traderId), eq(products.available, true), eq(products.moderationStatus, 'APPROVED'))).limit(8),
    ]);
    const [regionRows, cityRows, areaRows] = trader
      ? await Promise.all([
          trader.regionId ? db.select().from(regions).where(eq(regions.id, trader.regionId)).limit(1) : Promise.resolve([]),
          trader.cityId ? db.select().from(cities).where(eq(cities.id, trader.cityId)).limit(1) : Promise.resolve([]),
          trader.areaId ? db.select().from(areas).where(eq(areas.id, trader.areaId)).limit(1) : Promise.resolve([]),
        ])
      : [[], [], []];

    const liveSession = liveRows[0] ?? null;
    res.json({
      product: {
        ...product,
        categoryName: catRows[0]?.name ?? '',
        traderName: trader?.businessName ?? '',
        traderMarketId: trader?.marketId ?? '',
        traderLogoUrl: trader?.logoUrl ?? null,
        traderLive: Boolean(liveSession),
        traderIsLive: Boolean(liveSession),
        traderOnline: trader?.isOnline ?? false,
        traderOperatingHours: trader?.operatingHours ?? null,
        traderMarketLocation: trader?.marketLocation ?? null,
        traderRatingAvg: trader?.ratingAvg ?? '0.00',
        liveSessionId: liveSession?.id ?? null,
        regionId: trader?.regionId ?? null,
        regionName: regionRows[0]?.name ?? '',
        cityId: trader?.cityId ?? null,
        cityName: cityRows[0]?.name ?? '',
        areaId: trader?.areaId ?? null,
        areaName: areaRows[0]?.name ?? '',
      },
      trader: trader
        ? {
            ...trader,
            isLive: Boolean(liveSession),
            regionName: regionRows[0]?.name ?? '',
            cityName: cityRows[0]?.name ?? '',
            areaName: areaRows[0]?.name ?? '',
          }
        : null,
      liveSession,
      relatedProducts: relatedRows.filter((p) => p.id !== product.id).slice(0, 4),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load product details.');
  }
});

// Customer Product Report Endpoint
app.post('/api/products/:id/report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      reason: z.enum(['FAKE_PRODUCT', 'WRONG_PRICE', 'PROHIBITED', 'MISLEADING', 'SPAM', 'OTHER']),
      details: z.string().max(600).optional(),
    });
    const body = schema.parse(req.body);
    const [product] = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, req.params.id)).limit(1);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const [report] = await db
      .insert(productReports)
      .values({
        productId: product.id,
        reporterUserId: req.actor!.userId,
        reason: body.reason,
        details: body.details?.trim() ?? '',
        status: 'OPEN',
      })
      .returning();
    res.status(201).json({ report });
  } catch (err) {
    handleRouteError(res, err, 'Failed to submit product report.');
  }
});

app.get('/api/traders/:id', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(404).json({ error: 'Trader not found.' });
      return;
    }
    const trader = await loadTraderByIdSafe(req.params.id);
    if (!trader) {
      res.status(404).json({ error: 'Trader not found.' });
      return;
    }
    const [traderProducts, traderReviews, activeSessions, areaRow, recentSubs] = await Promise.all([
      db.select().from(products).where(and(eq(products.traderId, trader.id), eq(products.available, true))),
      db.select().from(reviews).where(eq(reviews.traderId, trader.id)).orderBy(desc(reviews.createdAt)),
      loadLiveSessionsByTraderSafe(trader.id),
      trader.areaId ? db.select().from(areas).where(eq(areas.id, trader.areaId)).limit(1) : Promise.resolve([]),
      db.select().from(traderSubOrders).where(eq(traderSubOrders.traderId, trader.id)).orderBy(desc(traderSubOrders.createdAt)).limit(12),
    ]);

    const subIds = recentSubs.map((s) => s.id);
    const subItems = subIds.length
      ? await db.select().from(orderItems).where(inArray(orderItems.subOrderId, subIds))
      : [];
    const recentPurchases = recentSubs.map((s) => {
      const items = subItems.filter((it) => it.subOrderId === s.id);
      const first = items[0];
      return {
        id: s.id,
        customerMarketId: s.customerMarketId,
        productSummary: first
          ? `${first.quantity}× ${first.productName}${items.length > 1 ? ` +${items.length - 1} more` : ''}`
          : 'Purchase',
        status: s.status,
        createdAt: s.createdAt,
      };
    });

    let activeParticipants: Array<{ displayName: string; role: string; marketId: string | null; canSpeak: boolean; canVideo: boolean }> = [];
    let recentPublicMessages: Array<{ id: string; senderName: string; senderRole: string; body: string; createdAt: Date }> = [];
    if (activeSessions[0]) {
      const [partRows, msgRows] = await Promise.all([
        db
          .select({
            displayName: liveParticipants.displayName,
            role: liveParticipants.role,
            marketId: liveParticipants.marketId,
            canSpeak: liveParticipants.canSpeak,
            canVideo: liveParticipants.canVideo,
          })
          .from(liveParticipants)
          .where(eq(liveParticipants.sessionId, activeSessions[0].id))
          .limit(24),
        db
          .select({
            id: liveMessages.id,
            senderName: liveMessages.senderName,
            senderRole: liveMessages.senderRole,
            body: liveMessages.body,
            createdAt: liveMessages.createdAt,
          })
          .from(liveMessages)
          .where(and(eq(liveMessages.sessionId, activeSessions[0].id), eq(liveMessages.isPrivateToHost, false)))
          .orderBy(desc(liveMessages.createdAt))
          .limit(8),
      ]);
      activeParticipants = partRows;
      recentPublicMessages = msgRows.reverse();
    }

    const settings = await getSettings();
    const subscriptionState = computeTraderSubscriptionState(trader, settings);

    res.json({
      trader: { ...trader, areaName: areaRow[0]?.name ?? '', subscriptionState },
      products: traderProducts,
      reviews: traderReviews,
      activeSessions,
      recentPurchases,
      activeParticipants,
      recentPublicMessages,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load trader storefront.');
  }
});

app.post('/api/traders/:id/follow', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const customerId = req.actor!.customerProfile!.id;
    const traderId = req.params.id;
    const [existing] = await db
      .select()
      .from(traderFollows)
      .where(and(eq(traderFollows.customerId, customerId), eq(traderFollows.traderId, traderId)))
      .limit(1);
    if (existing) {
      await db.delete(traderFollows).where(eq(traderFollows.id, existing.id));
      res.json({ following: false });
      return;
    }
    await db.insert(traderFollows).values({ customerId, traderId });
    res.json({ following: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update follow status.');
  }
});

// ── Customer Location Change (NEVER rewrites historical orders!) ────────────
app.post('/api/customer/location', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      areaId: z.string().uuid(),
      streetAddress: z.string().max(240).optional(),
      gpsLat: z.number().optional().nullable(),
      gpsLng: z.number().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const customer = req.actor!.customerProfile!;

    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc || !loc.area.active) {
      res.status(400).json({ error: 'Selected location is not active in our service database.' });
      return;
    }

    const assignedDp = await assignBestDeliveryPoint(loc.area.id);

    await db
      .update(customerProfiles)
      .set({
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        streetAddress: body.streetAddress ?? customer.streetAddress ?? '',
        gpsLat: body.gpsLat ?? null,
        gpsLng: body.gpsLng ?? null,
        defaultDeliveryPointId: assignedDp?.id ?? null,
        locationCovered: Boolean(assignedDp),
        updatedAt: new Date(),
      })
      .where(eq(customerProfiles.id, customer.id));

    await db.insert(notifications).values({
      userId: req.actor!.userId,
      title: 'Registered delivery location updated',
      message: assignedDp
        ? `Future orders will use ${loc.area.name}, ${loc.city.name} and Delivery Point ${assignedDp.name} (${assignedDp.deliveryCode}). Existing orders remain unchanged.`
        : `Your address is now ${loc.area.name}, ${loc.city.name}. This area is not yet covered by an active delivery point.`,
      linkPath: '/account',
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'CUSTOMER',
      action: 'CUSTOMER_LOCATION_CHANGED',
      entityType: 'customer_profiles',
      entityId: customer.marketId,
      newValue: {
        area: loc.area.name,
        city: loc.city.name,
        newDeliveryCode: assignedDp?.deliveryCode ?? null,
        covered: Boolean(assignedDp),
      },
      reason: 'Customer relocated (existing orders protected)',
    });

    res.json({
      location: {
        country: loc.country.name,
        region: loc.region.name,
        city: loc.city.name,
        area: loc.area.name,
        covered: Boolean(assignedDp),
        deliveryPoint: assignedDp,
      },
      marketId: customer.marketId,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update location.');
  }
});

// Customer Account Activation Step 1: Save/Confirm Location & WhatsApp Number before activation payment
app.post('/api/customer/activation-details', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      areaId: z.string().uuid(),
      streetAddress: z.string().max(240).optional(),
      ghanaPostGps: z.string().trim().max(24).optional(),
      gpsLat: z.number().min(-90).max(90).nullable().optional(),
      gpsLng: z.number().min(-180).max(180).nullable().optional(),
      whatsappNumber: z.string().min(6).max(30),
      countryCode: z.string().regex(/^\+?\d{1,3}$/).optional(),
    });
    const body = schema.parse(req.body);
    const actor = req.actor!;
    const customer = actor.customerProfile!;

    const normalizedGps = body.ghanaPostGps !== undefined ? normalizeGhanaPostGps(body.ghanaPostGps) : undefined;
    if (normalizedGps && !isValidGhanaPostGps(normalizedGps)) {
      res.status(400).json({ error: 'Enter a valid GhanaPost GPS Digital Address (e.g. GA-183-8164).' });
      return;
    }
    const hasLat = typeof body.gpsLat === 'number';
    const hasLng = typeof body.gpsLng === 'number';
    if (hasLat && hasLng && !isWithinGhanaBounds(body.gpsLat!, body.gpsLng!)) {
      res.status(400).json({ error: 'Captured GPS coordinates are outside Ghana bounds.' });
      return;
    }

    const normalizedPhone = normalizeWhatsAppNumber(body.whatsappNumber, body.countryCode);
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid Ghanaian (+233) or international phone number.' });
      return;
    }

    const existingOwner = await findUserByPhoneOrWhatsApp(normalizedPhone);
    if (existingOwner && existingOwner.id !== actor.userId) {
      res.status(409).json({ error: 'This phone number is already linked to another Dwadie account.' });
      return;
    }

    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc || !loc.area.active) {
      res.status(400).json({ error: 'Selected location is not active in our service database.' });
      return;
    }

    const assignedDp = await assignBestDeliveryPoint(loc.area.id);
    const now = new Date();

    const [currentUser] = await db
      .select({ whatsappNumber: users.whatsappNumber, whatsappVerified: users.whatsappVerified })
      .from(users)
      .where(eq(users.id, actor.userId))
      .limit(1);
    const numberChanged = currentUser?.whatsappNumber !== normalizedPhone;
    const stillVerified = Boolean(currentUser?.whatsappVerified && !numberChanged);

    await db
      .update(users)
      .set({
        phone: normalizedPhone,
        whatsappNumber: normalizedPhone,
        ...(numberChanged ? { whatsappVerified: false, whatsappVerifiedAt: null } : {}),
        updatedAt: now,
      })
      .where(eq(users.id, actor.userId));

    await db
      .update(customerProfiles)
      .set({
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        streetAddress: (body.streetAddress ?? customer.streetAddress ?? '').trim(),
        ...(normalizedGps !== undefined ? { ghanaPostGps: normalizedGps } : {}),
        ...(hasLat && hasLng ? { gpsLat: body.gpsLat!, gpsLng: body.gpsLng! } : {}),
        defaultDeliveryPointId: assignedDp?.id ?? null,
        locationCovered: Boolean(assignedDp),
        updatedAt: now,
      })
      .where(eq(customerProfiles.id, customer.id));

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: 'CUSTOMER',
      action: 'CUSTOMER_ACTIVATION_DETAILS_SAVED',
      entityType: 'customer_profiles',
      entityId: customer.marketId,
      newValue: {
        area: loc.area.name,
        city: loc.city.name,
        covered: Boolean(assignedDp),
        deliveryCode: assignedDp?.deliveryCode ?? null,
        whatsappProvided: true,
        whatsappVerified: stillVerified,
      },
      reason: 'Customer confirmed location and WhatsApp number for account activation',
    });

    const specialDeliveryNotice = assignedDp
      ? null
      : `Your area (${loc.area.name}, ${loc.city.name}) does not yet have a registered Delivery Point, so orders will kindly use Special Delivery. Our office will soon provide a Delivery Point and you can update your location anytime.`;

    const otpSettings = await getSettings();
    const otpVerificationRequired = Boolean(otpSettings.smsOtpEnabled || otpSettings.whatsappOtpEnabled);

    res.json({
      ok: true,
      whatsappNumber: normalizedPhone,
      whatsappVerified: stillVerified,
      otpVerificationRequired,
      ghanaPostGps: normalizedGps !== undefined ? normalizedGps : (customer.ghanaPostGps ?? ''),
      location: {
        country: loc.country.name,
        region: loc.region.name,
        city: loc.city.name,
        area: loc.area.name,
        covered: Boolean(assignedDp),
        deliveryPoint: assignedDp,
      },
      specialDeliveryNotice,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save activation details.');
  }
});

app.get('/api/customer/orders', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const customerId = req.actor!.customerProfile!.id;
    const [orders, requests, refs] = await Promise.all([
      db.select().from(parentOrders).where(eq(parentOrders.customerId, customerId)).orderBy(desc(parentOrders.createdAt)),
      db.select().from(purchaseRequests).where(eq(purchaseRequests.customerId, customerId)).orderBy(desc(purchaseRequests.createdAt)),
      db.select().from(referralRewards).where(eq(referralRewards.referrerUserId, req.actor!.userId)).orderBy(desc(referralRewards.createdAt)),
    ]);

    const enriched = await Promise.all(
      orders.map(async (ord) => {
        const subs = await db.select().from(traderSubOrders).where(eq(traderSubOrders.parentOrderId, ord.id));
        const events = await db
          .select()
          .from(orderStatusEvents)
          .where(eq(orderStatusEvents.parentOrderId, ord.id))
          .orderBy(desc(orderStatusEvents.createdAt));
        const subsWithItems = await Promise.all(
          subs.map(async (s) => ({
            ...s,
            items: await db.select().from(orderItems).where(eq(orderItems.subOrderId, s.id)),
          })),
        );
        return { ...ord, subOrders: subsWithItems, statusEvents: events };
      }),
    );

    res.json({ orders: enriched, purchaseRequests: requests, referrals: refs });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load orders.');
  }
});

app.post('/api/customer/disputes', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      parentOrderId: z.string().uuid(),
      subOrderId: z.string().uuid().optional(),
      category: z.enum(['WRONG_PRODUCT', 'MISSING_QTY', 'DAMAGED', 'POOR_QUALITY', 'WEIGHT_ERROR', 'NON_DELIVERY', 'OTHER']),
      description: z.string().min(5).max(1000),
    });
    const body = schema.parse(req.body);
    const disputeRef = await generateRef('DSP');
    const [created] = await db
      .insert(disputes)
      .values({
        disputeRef,
        parentOrderId: body.parentOrderId,
        subOrderId: body.subOrderId ?? null,
        openedByUserId: req.actor!.userId,
        category: body.category,
        description: body.description.trim(),
        status: 'OPEN',
      })
      .returning();
    res.status(201).json({ dispute: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to file dispute.');
  }
});

app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [rows, unreadRows] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, req.actor!.userId))
        .orderBy(desc(notifications.createdAt))
        .limit(50),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.userId, req.actor!.userId), eq(notifications.read, false))),
    ]);
    res.json({
      notifications: rows,
      unreadCount: unreadRows[0]?.count ?? 0,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load notifications.');
  }
});

app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const idParam = z.string().uuid().safeParse(req.params.id);
    if (!idParam.success) {
      res.status(400).json({ error: 'Invalid notification id.' });
      return;
    }

    await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.id, idParam.data), eq(notifications.userId, req.actor!.userId)));

    const unreadRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, req.actor!.userId), eq(notifications.read, false)));

    res.json({ ok: true, unreadCount: unreadRows[0]?.count ?? 0 });
  } catch (err) {
    handleRouteError(res, err, 'Failed to mark notification read.');
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ read: true })
      .where(eq(notifications.userId, req.actor!.userId));
    res.json({ ok: true, unreadCount: 0 });
  } catch (err) {
    handleRouteError(res, err, 'Failed to mark notifications read.');
  }
});

// ── Head Admin Announcements (Traders Only / Customers Only / Entire App) ───
const ANNOUNCEMENT_AUDIENCE_SCHEMA = z.enum(['TRADERS', 'CUSTOMERS', 'ALL']);

app.get('/api/admin/announcements', requireRoles('MAIN_HEAD_ADMIN'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityType, 'platform_announcement'))
      .orderBy(desc(auditEvents.createdAt))
      .limit(60);

    const announcements = rows.map((row) => {
      const nv = (row.newValue || {}) as Record<string, unknown>;
      const audience =
        nv.audience === 'TRADERS' || nv.audience === 'CUSTOMERS' || nv.audience === 'ALL'
          ? nv.audience
          : 'ALL';
      return {
        id: row.id,
        audience,
        title: typeof nv.title === 'string' ? nv.title : 'Announcement',
        message: typeof nv.message === 'string' ? nv.message : '',
        recipientCount: typeof nv.recipientCount === 'number' ? nv.recipientCount : 0,
        sentByEmail: row.actorEmail || 'Head Admin',
        createdAt: row.createdAt,
      };
    });

    res.json({ announcements });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load announcements.');
  }
});

app.post('/api/admin/announcements', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      audience: ANNOUNCEMENT_AUDIENCE_SCHEMA,
      title: z.string().trim().min(2, 'Please enter a short headline.').max(120, 'Title must be 120 characters or fewer.'),
      message: z.string().trim().min(3, 'Please enter the announcement message.').max(1500, 'Message must be 1500 characters or fewer.'),
    });
    const body = schema.parse(req.body ?? {});

    const targetRoles: Array<'TRADER' | 'CUSTOMER'> =
      body.audience === 'TRADERS'
        ? ['TRADER']
        : body.audience === 'CUSTOMERS'
          ? ['CUSTOMER']
          : ['TRADER', 'CUSTOMER'];

    const channel =
      body.audience === 'TRADERS'
        ? 'ANNOUNCEMENT_TRADERS'
        : body.audience === 'CUSTOMERS'
          ? 'ANNOUNCEMENT_CUSTOMERS'
          : 'ANNOUNCEMENT_ALL';

    const recipients = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.status, 'ACTIVE'), inArray(users.role, targetRoles)));

    const notifValues = recipients.map((u) => ({
      userId: u.id,
      title: body.title,
      message: body.message,
      channel,
      linkPath: u.role === 'TRADER' ? '/trader' : '/account',
      read: false,
    }));

    const BATCH_SIZE = 200;
    for (let i = 0; i < notifValues.length; i += BATCH_SIZE) {
      await db.insert(notifications).values(notifValues.slice(i, i + BATCH_SIZE));
    }

    const [auditRow] = await db
      .insert(auditEvents)
      .values({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: req.actor!.role,
        action: 'HEAD_ADMIN_ANNOUNCEMENT_SENT',
        entityType: 'platform_announcement',
        entityId: body.audience,
        newValue: {
          audience: body.audience,
          title: body.title,
          message: body.message,
          recipientCount: recipients.length,
        },
        reason: `Head Admin announcement to ${body.audience}`,
      })
      .returning();

    res.status(201).json({
      ok: true,
      recipientCount: recipients.length,
      announcement: {
        id: auditRow.id,
        audience: body.audience,
        title: body.title,
        message: body.message,
        recipientCount: recipients.length,
        sentByEmail: req.actor!.email || 'Head Admin',
        createdAt: auditRow.createdAt,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send announcement.');
  }
});

// ── One-Time Customer Activation Payment ────────────────────────────────────
app.post('/api/payments/customer-activation', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ channels: PAYSTACK_CHANNELS_SCHEMA }).optional();
    const body = schema.parse(req.body ?? {});
    const channels = normalizeChannels(body?.channels);

    const customer = req.actor!.customerProfile!;
    if (customer.isActivated) {
      res.status(409).json({ error: 'Your customer account is already activated for live conversations.' });
      return;
    }
    const [freshUser] = await db
      .select({ whatsappNumber: users.whatsappNumber, phone: users.phone, whatsappVerified: users.whatsappVerified })
      .from(users)
      .where(eq(users.id, req.actor!.userId))
      .limit(1);
    const hasWhatsApp = Boolean(freshUser?.whatsappNumber || freshUser?.phone);
    if (!customer.areaId || !hasWhatsApp) {
      res.status(400).json({
        code: 'ACTIVATION_DETAILS_REQUIRED',
        error: 'Please provide your delivery location and phone number before completing account activation.',
      });
      return;
    }
    const settings = await getSettings();
    if (!settings.customerActivationFeeEnabled) {
      res.status(409).json({ error: 'Account activation fee is not required right now. You can use all marketplace features directly.' });
      return;
    }
    const otpVerificationRequired = Boolean(settings.smsOtpEnabled || settings.whatsappOtpEnabled);
    if (otpVerificationRequired && !freshUser?.whatsappVerified) {
      res.status(400).json({
        code: 'WHATSAPP_VERIFICATION_REQUIRED',
        error: 'Please verify your phone number with the 6-digit SMS activation code before paying the activation fee.',
      });
      return;
    }

    const feeAmount = Number(settings.customerActivationFee);
    const paymentRef = await generateRef('ACT');
    const idempotencyKey = `act-${customer.id}-${Date.now()}`;

    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: req.actor!.email,
      amount: feeAmount,
      currency: settings.currencyCode,
      purpose: 'CUSTOMER_ACTIVATION',
      channels,
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        customerMarketId: customer.marketId,
        userId: req.actor!.userId,
      },
    });

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        userId: req.actor!.userId,
        purpose: 'CUSTOMER_ACTIVATION',
        provider: initResult.provider,
        amount: feeAmount.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: initResult.note,
      })
      .returning();

    res.status(201).json({
      payment,
      paymentInit: initResult,
      activationFee: feeAmount.toFixed(2),
      currencySymbol: settings.currencySymbol,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to initiate one-time activation payment.');
  }
});

// ── Customer Funding Balance / Wallet ────────────────────────────────────────
app.get('/api/wallet', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const customer = req.actor!.customerProfile!;
    const settings = await getSettings();
    const [balance, txRows, pendingTopups, activeDeliveryPoints] = await Promise.all([
      getCustomerWalletBalance(customer.id),
      db
        .select()
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.customerId, customer.id),
            inArray(ledgerEntries.category, [...WALLET_LEDGER_CATEGORIES]),
          ),
        )
        .orderBy(desc(ledgerEntries.createdAt))
        .limit(100),
      db
        .select()
        .from(payments)
        .where(and(eq(payments.userId, req.actor!.userId), eq(payments.purpose, 'WALLET_TOPUP')))
        .orderBy(desc(payments.createdAt))
        .limit(20),
      db
        .select({
          id: deliveryPoints.id,
          deliveryCode: deliveryPoints.deliveryCode,
          name: deliveryPoints.name,
          streetAddress: deliveryPoints.streetAddress,
          operatingHours: deliveryPoints.operatingHours,
          active: deliveryPoints.active,
        })
        .from(deliveryPoints)
        .where(eq(deliveryPoints.active, true))
        .orderBy(deliveryPoints.name),
    ]);

    const totalCredited = txRows
      .filter((t) => t.direction === 'CREDIT')
      .reduce((acc, t) => acc + Number(t.amount), 0);
    const totalSpent = txRows
      .filter((t) => t.direction === 'DEBIT')
      .reduce((acc, t) => acc + Number(t.amount), 0);

    res.json({
      marketId: customer.marketId,
      isActivated: customer.isActivated,
      activationFee: settings.customerActivationFee,
      currencyCode: settings.currencyCode,
      currencySymbol: settings.currencySymbol,
      balance: balance.toFixed(2),
      totalCredited: totalCredited.toFixed(2),
      totalSpent: totalSpent.toFixed(2),
      transactions: txRows,
      topupAttempts: pendingTopups,
      deliveryPoints: activeDeliveryPoints,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load funding balance.');
  }
});

app.post('/api/wallet/topup/initiate', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      amount: z.number().finite().min(1).max(50000),
      channels: PAYSTACK_CHANNELS_SCHEMA,
      idempotencyKey: z.string().min(6).max(100).optional(),
    });
    const body = schema.parse(req.body);
    const channels = normalizeChannels(body.channels);
    const amountRounded = Math.round(body.amount * 100) / 100;
    const customer = req.actor!.customerProfile!;
    const settings = await getSettings();
    const paymentRef = await generateRef('WLT');
    const idempotencyKey = body.idempotencyKey || `wlt-${customer.id}-${Date.now()}`;

    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: req.actor!.email,
      amount: amountRounded,
      currency: settings.currencyCode,
      purpose: 'WALLET_TOPUP',
      channels,
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        customerMarketId: customer.marketId,
        userId: req.actor!.userId,
      },
    });

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        userId: req.actor!.userId,
        purpose: 'WALLET_TOPUP',
        provider: initResult.provider,
        amount: amountRounded.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: initResult.note,
      })
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'CUSTOMER',
      action: 'WALLET_TOPUP_INITIATED',
      entityType: 'payments',
      entityId: paymentRef,
      newValue: {
        amount: amountRounded.toFixed(2),
        status: initResult.status,
        channels,
        mode: initResult.mode,
        customerMarketId: customer.marketId,
      },
    });

    res.status(201).json({ payment, paymentInit: initResult });
  } catch (err) {
    handleRouteError(res, err, 'Failed to initiate wallet funding.');
  }
});

app.post('/api/wallet/pay-activation', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const settings = await getSettings();
    if (!settings.customerActivationFeeEnabled) {
      res.status(409).json({ error: 'Account activation fee is not required right now. You can use all marketplace features directly.' });
      return;
    }
    const fee = Math.round(Number(settings.customerActivationFee) * 100) / 100;

    const result = await db.transaction(async (tx) => {
      const [cp] = await tx
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, actor.userId))
        .for('update')
        .limit(1);
      if (!cp) throw Object.assign(new Error('Customer profile not found.'), { statusCode: 404 });
      if (cp.isActivated) {
        throw Object.assign(new Error('Your customer account is already activated.'), { statusCode: 409 });
      }
      const [freshUser] = await tx
        .select({ whatsappNumber: users.whatsappNumber, phone: users.phone, whatsappVerified: users.whatsappVerified })
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);
      if (!cp.areaId || !(freshUser?.whatsappNumber || freshUser?.phone)) {
        throw Object.assign(
          new Error('Please provide your delivery location and phone number before completing account activation.'),
          { statusCode: 400, code: 'ACTIVATION_DETAILS_REQUIRED' },
        );
      }
      const otpVerificationRequired = Boolean(settings.smsOtpEnabled || settings.whatsappOtpEnabled);
      if (otpVerificationRequired && !freshUser?.whatsappVerified) {
        throw Object.assign(
          new Error('Please verify your phone number with the 6-digit SMS activation code before paying the activation fee.'),
          { statusCode: 400, code: 'WHATSAPP_VERIFICATION_REQUIRED' },
        );
      }

      const currentBal = await getCustomerWalletBalance(cp.id, tx);
      if (currentBal < fee) {
        throw Object.assign(
          new Error(
            `Insufficient balance (${settings.currencySymbol} ${currentBal.toFixed(2)}). Fund at least ${settings.currencySymbol} ${(fee - currentBal).toFixed(2)} more to activate.`,
          ),
          { statusCode: 400 },
        );
      }

      const paymentRef = await generateRef('ACT');
      const [payment] = await tx
        .insert(payments)
        .values({
          paymentRef,
          idempotencyKey: `act-wallet-${cp.id}`,
          userId: actor.userId,
          purpose: 'CUSTOMER_ACTIVATION',
          provider: 'WALLET_BALANCE',
          amount: fee.toFixed(2),
          currencyCode: settings.currencyCode,
          status: 'CONFIRMED',
          rawStatusNote: 'Paid from customer funding balance.',
        })
        .returning();

      await tx.insert(ledgerEntries).values({
        entryRef: await generateRef('LDG'),
        category: 'CUSTOMER_WALLET_SPEND',
        direction: 'DEBIT',
        amount: fee.toFixed(2),
        currencyCode: settings.currencyCode,
        customerId: cp.id,
        description: `One-time live access activation fee paid from balance (${paymentRef}).`,
      });

      await tx
        .update(customerProfiles)
        .set({ isActivated: true, activationPaidAt: new Date(), updatedAt: new Date() })
        .where(eq(customerProfiles.id, cp.id));

      if (cp.referredByCustomerId) {
        await tx
          .update(referralRewards)
          .set({ status: 'APPROVED', qualifyingPaymentId: payment.id, updatedAt: new Date() })
          .where(
            and(
              eq(referralRewards.referredUserId, actor.userId),
              eq(referralRewards.programType, 'CUSTOMER'),
              eq(referralRewards.status, 'PENDING'),
            ),
          );
      }

      await tx.insert(notifications).values({
        userId: actor.userId,
        title: 'Live Access Activated',
        message: `Your one-time ${settings.currencySymbol}${fee.toFixed(2)} activation was paid from your balance. You can now join live rooms and talk to traders.`,
        linkPath: '/',
      });

      const balanceAfter = Math.round((currentBal - fee) * 100) / 100;
      return { payment, balanceAfter, marketId: cp.marketId, balanceBefore: currentBal };
    });

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: 'CUSTOMER',
      action: 'CUSTOMER_ACTIVATED_FROM_WALLET',
      entityType: 'customer_profiles',
      entityId: result.marketId,
      previousValue: { isActivated: false, balance: result.balanceBefore.toFixed(2) },
      newValue: { isActivated: true, balance: result.balanceAfter.toFixed(2), fee: fee.toFixed(2) },
    });

    res.json({ ok: true, payment: result.payment, balance: result.balanceAfter.toFixed(2) });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    const code = (err as { code?: string }).code;
    if (status) {
      res.status(status).json({ error: (err as Error).message, ...(code ? { code } : {}) });
      return;
    }
    handleRouteError(res, err, 'Failed to pay activation from balance.');
  }
});

app.post('/api/wallet/pay-order/:orderId', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const settings = await getSettings();

    const result = await db.transaction(async (tx) => {
      const [cp] = await tx
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, actor.userId))
        .for('update')
        .limit(1);
      if (!cp) throw Object.assign(new Error('Customer profile not found.'), { statusCode: 404 });

      const [ord] = await tx
        .select()
        .from(parentOrders)
        .where(and(eq(parentOrders.id, req.params.orderId), eq(parentOrders.customerId, cp.id)))
        .for('update')
        .limit(1);
      if (!ord) throw Object.assign(new Error('Order not found.'), { statusCode: 404 });
      if (ord.paymentStatus === 'CONFIRMED') {
        throw Object.assign(new Error('Order is already paid.'), { statusCode: 409 });
      }

      const amountDue = Math.round(Number(ord.totalPayableAmount) * 100) / 100;
      const currentBal = await getCustomerWalletBalance(cp.id, tx);
      if (currentBal < amountDue) {
        throw Object.assign(
          new Error(
            `Insufficient balance (${settings.currencySymbol} ${currentBal.toFixed(2)}). Need ${settings.currencySymbol} ${(amountDue - currentBal).toFixed(2)} more.`,
          ),
          { statusCode: 400 },
        );
      }

      const paymentRef = await generateRef('PAY');
      const [payment] = await tx
        .insert(payments)
        .values({
          paymentRef,
          idempotencyKey: `ord-wallet-${ord.id}`,
          parentOrderId: ord.id,
          userId: actor.userId,
          purpose: 'ORDER_PAYMENT',
          provider: 'WALLET_BALANCE',
          amount: amountDue.toFixed(2),
          currencyCode: settings.currencyCode,
          status: 'CONFIRMED',
          rawStatusNote: `Order ${ord.orderRef} paid from customer funding balance.`,
        })
        .returning();

      await tx.insert(ledgerEntries).values({
        entryRef: await generateRef('LDG'),
        category: 'CUSTOMER_WALLET_SPEND',
        direction: 'DEBIT',
        amount: amountDue.toFixed(2),
        currencyCode: settings.currencyCode,
        parentOrderId: ord.id,
        customerId: cp.id,
        description: `Order ${ord.orderRef} paid from funding balance (${paymentRef}).`,
      });

      await applyPaidParentOrderEffects({
        executor: tx,
        parentOrderId: ord.id,
        settings,
        paymentMethodLabel: 'WALLET_BALANCE',
        actingUserId: actor.userId,
        actingRole: 'CUSTOMER',
      });

      const balanceAfter = Math.round((currentBal - amountDue) * 100) / 100;
      return { orderRef: ord.orderRef, payment, balanceAfter, balanceBefore: currentBal, amountDue };
    });

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: 'CUSTOMER',
      action: 'ORDER_PAID_FROM_WALLET',
      entityType: 'parent_orders',
      entityId: result.orderRef,
      previousValue: { balance: result.balanceBefore.toFixed(2), paymentStatus: 'UNPAID' },
      newValue: { balance: result.balanceAfter.toFixed(2), paymentStatus: 'CONFIRMED', amount: result.amountDue.toFixed(2) },
    });

    res.json({ ok: true, payment: result.payment, balance: result.balanceAfter.toFixed(2) });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status) {
      res.status(status).json({ error: (err as Error).message });
      return;
    }
    handleRouteError(res, err, 'Failed to pay order from balance.');
  }
});

// ── Pay Any Unpaid Order Directly via Paystack (MoMo & Card) ────────────────
app.post('/api/orders/:orderId/pay-paystack', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ channels: PAYSTACK_CHANNELS_SCHEMA }).optional();
    const body = schema.parse(req.body ?? {});
    const channels = normalizeChannels(body?.channels);

    const customer = req.actor!.customerProfile!;
    const [ord] = await db
      .select()
      .from(parentOrders)
      .where(and(eq(parentOrders.id, req.params.orderId), eq(parentOrders.customerId, customer.id)))
      .limit(1);

    if (!ord) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (ord.paymentStatus === 'CONFIRMED') {
      res.status(409).json({ error: 'Order is already paid.' });
      return;
    }

    const settings = await getSettings();
    const amountDue = Math.round(Number(ord.totalPayableAmount) * 100) / 100;
    const paymentRef = await generateRef('PAY');
    const idempotencyKey = `pay-ord-${ord.id}-${Date.now()}`;

    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: req.actor!.email,
      amount: amountDue,
      currency: settings.currencyCode,
      purpose: 'ORDER_PAYMENT',
      channels,
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        orderRef: ord.orderRef,
        parentOrderId: ord.id,
        customerMarketId: customer.marketId,
      },
    });

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        parentOrderId: ord.id,
        userId: req.actor!.userId,
        purpose: 'ORDER_PAYMENT',
        provider: initResult.provider,
        amount: amountDue.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: initResult.note,
      })
      .returning();

    if (initResult.status === 'PENDING') {
      await db
        .update(parentOrders)
        .set({ paymentStatus: 'PROCESSING', updatedAt: new Date() })
        .where(eq(parentOrders.id, ord.id));
    }

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'CUSTOMER',
      action: 'ORDER_PAYSTACK_INITIATED',
      entityType: 'parent_orders',
      entityId: ord.orderRef,
      newValue: { paymentRef, amount: amountDue.toFixed(2), channels, mode: initResult.mode, status: initResult.status },
    });

    res.status(201).json({ orderRef: ord.orderRef, payment, paymentInit: initResult });
  } catch (err) {
    handleRouteError(res, err, 'Failed to start Paystack checkout for this order.');
  }
});

// ── Real-Time Server-Side Paystack Transaction Verification ─────────────────
app.get('/api/payments/verify/:reference', requireAuth, async (req: AuthRequest, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!reference || reference.length > 100 || !/^[A-Za-z0-9_-]+$/.test(reference)) {
      res.status(400).json({ error: 'Invalid payment reference.' });
      return;
    }

    const [pay] = await db
      .select()
      .from(payments)
      .where(eq(payments.paymentRef, reference))
      .limit(1);

    if (!pay) {
      res.status(404).json({ error: 'Payment reference not found.' });
      return;
    }

    // Strict ownership check: payer or Main Head Admin only
    if (pay.userId !== req.actor!.userId && req.actor!.role !== 'MAIN_HEAD_ADMIN') {
      res.status(403).json({ error: 'You are not allowed to inspect this payment.' });
      return;
    }

    // Already confirmed in DB (e.g., by webhook or wallet payment)
    if (pay.status === 'CONFIRMED') {
      let walletBalance: string | undefined;
      const [cp] = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, pay.userId))
        .limit(1);
      if (cp) walletBalance = (await getCustomerWalletBalance(cp.id)).toFixed(2);
      res.json({
        verified: true,
        alreadyConfirmed: true,
        status: 'CONFIRMED',
        gatewayStatus: 'success',
        paymentRef: pay.paymentRef,
        purpose: pay.purpose,
        amount: pay.amount,
        currencyCode: pay.currencyCode,
        parentOrderId: pay.parentOrderId,
        walletBalance,
        message: 'Payment already confirmed.',
      });
      return;
    }

    const verify = await verifyTransactionWithPaystack(reference);
    if (!verify.configured) {
      res.status(503).json({
        verified: false,
        status: pay.status,
        gatewayStatus: 'UNCONFIGURED',
        paymentRef: pay.paymentRef,
        message: verify.note,
      });
      return;
    }

    if (verify.verified) {
      const confirmed = await confirmVerifiedPayment({
        reference,
        amountSubunits: verify.amountSubunits,
        currency: verify.currency,
        providerTransactionId: verify.transactionId,
        channel: verify.channel,
        gatewayResponse: verify.gatewayResponse,
        actingUserId: req.actor!.userId,
        actingRole: req.actor!.role,
      });

      if (!confirmed.ok) {
        res.status(409).json({
          verified: false,
          status: confirmed.reason || 'FAILED',
          gatewayStatus: verify.status,
          paymentRef: pay.paymentRef,
          message:
            confirmed.reason === 'ORDER_ALREADY_PAID'
              ? 'This order was already paid via another method. The extra Paystack charge is flagged for refund review.'
              : 'Gateway amount or currency did not match the expected charge. Payment was not credited.',
        });
        return;
      }

      res.json({
        verified: true,
        alreadyConfirmed: Boolean(confirmed.alreadyConfirmed),
        status: 'CONFIRMED',
        gatewayStatus: verify.status,
        channel: verify.channel,
        paymentRef: pay.paymentRef,
        purpose: pay.purpose,
        amount: pay.amount,
        currencyCode: pay.currencyCode,
        parentOrderId: pay.parentOrderId,
        walletBalance: confirmed.walletBalance,
        message: verify.note,
      });
      return;
    }

    if (verify.reachable && (verify.status === 'failed' || verify.status === 'abandoned')) {
      await db
        .update(payments)
        .set({
          status: 'FAILED',
          rawStatusNote: verify.gatewayResponse || `Payment ${verify.status} on Paystack.`,
          updatedAt: new Date(),
        })
        .where(and(eq(payments.id, pay.id), eq(payments.status, 'PENDING')));
    }

    res.json({
      verified: false,
      status: verify.status === 'failed' || verify.status === 'abandoned' ? 'FAILED' : pay.status,
      gatewayStatus: verify.status,
      channel: verify.channel,
      paymentRef: pay.paymentRef,
      purpose: pay.purpose,
      amount: pay.amount,
      currencyCode: pay.currencyCode,
      message: verify.note,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to verify Paystack transaction.');
  }
});

// ── Live Video Sessions & Moderation ─────────────────────────────────────────
app.get('/api/live/sessions/:id', async (req, res) => {
  try {
    const actor = await resolveActorFromRequest(req);
    const settings = await getSettings();
    const session = await loadLiveSessionByIdSafe(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const fullTrader = await loadTraderByIdSafe(session.traderId);
    const trader = fullTrader
      ? {
          id: fullTrader.id,
          userId: fullTrader.userId,
          marketId: fullTrader.marketId,
          businessName: fullTrader.businessName,
          description: fullTrader.description,
          logoUrl: fullTrader.logoUrl,
          bannerUrl: fullTrader.bannerUrl,
          categoryId: fullTrader.categoryId,
          countryId: fullTrader.countryId,
          regionId: fullTrader.regionId,
          cityId: fullTrader.cityId,
          areaId: fullTrader.areaId,
          marketLocation: fullTrader.marketLocation,
          marketCorner: fullTrader.marketCorner,
          pickupTag: fullTrader.pickupTag,
          businessAddress: fullTrader.businessAddress,
          operatingHours: fullTrader.operatingHours,
          verificationStatus: fullTrader.verificationStatus,
          subscriptionStatus: fullTrader.subscriptionStatus,
          trialEndsAt: fullTrader.trialEndsAt,
          subscriptionRenewsAt: fullTrader.subscriptionRenewsAt,
          ratingAvg: fullTrader.ratingAvg,
          completedSalesCount: fullTrader.completedSalesCount,
          isOnline: fullTrader.isOnline,
          isLive: fullTrader.isLive,
          premiumLiveEnabled: fullTrader.premiumLiveEnabled,
          premiumLiveSuspended: fullTrader.premiumLiveSuspended,
          premiumLiveExpiresAt: fullTrader.premiumLiveExpiresAt,
          premiumVoiceCapacityOverride: fullTrader.premiumVoiceCapacityOverride,
          customStreamingHoursOverride: fullTrader.customStreamingHoursOverride,
          referralCode: fullTrader.referralCode,
          createdAt: fullTrader.createdAt,
          updatedAt: fullTrader.updatedAt,
        }
      : undefined;

    const activationFeeEnabled = Boolean(settings.customerActivationFeeEnabled);
    const isPrivileged =
      actor?.role === 'TRADER' ||
      actor?.role === 'MAIN_HEAD_ADMIN' ||
      Boolean(actor?.customerProfile?.isActivated) ||
      Boolean(actor?.role === 'CUSTOMER' && !activationFeeEnabled);
    const isOwningHost = Boolean(actor?.role === 'TRADER' && actor.traderProfile?.id === session.traderId);
    const isHostOrAdmin = actor?.role === 'MAIN_HEAD_ADMIN' || isOwningHost;

    // Safe read-only public preview: unregistered visitors & unactivated customers can watch live
    // broadcasts, see featured products, public participants, and non-private group chat, while
    // strictly blocking chat/voice/orders until registered & activated.
    const [traderProducts, participants, messages, recentSubs, queueRows, activeVoiceRows] = await Promise.all([
      isHostOrAdmin
        ? db.select().from(products).where(eq(products.traderId, session.traderId))
        : db
            .select()
            .from(products)
            .where(and(eq(products.traderId, session.traderId), eq(products.moderationStatus, 'APPROVED'))),
      db
        .select({
          userId: liveParticipants.userId,
          displayName: liveParticipants.displayName,
          role: liveParticipants.role,
          marketId: liveParticipants.marketId,
          handRaised: liveParticipants.handRaised,
          canSpeak: liveParticipants.canSpeak,
          canVideo: liveParticipants.canVideo,
          isMuted: liveParticipants.isMuted,
        })
        .from(liveParticipants)
        .where(and(eq(liveParticipants.sessionId, session.id), isNull(liveParticipants.leftAt))),
      db
        .select({
          id: liveMessages.id,
          senderName: liveMessages.senderName,
          senderRole: liveMessages.senderRole,
          senderMarketId: liveMessages.senderMarketId,
          kind: liveMessages.kind,
          body: liveMessages.body,
          isPrivateToHost: liveMessages.isPrivateToHost,
          createdAt: liveMessages.createdAt,
        })
        .from(liveMessages)
        .where(and(eq(liveMessages.sessionId, session.id), eq(liveMessages.isPrivateToHost, false)))
        .orderBy(liveMessages.createdAt)
        .limit(80),
      db
        .select()
        .from(traderSubOrders)
        .where(eq(traderSubOrders.traderId, session.traderId))
        .orderBy(desc(traderSubOrders.createdAt))
        .limit(10),
      db
        .select({
          id: voiceRequests.id,
          sessionId: voiceRequests.sessionId,
          userId: voiceRequests.userId,
          marketId: voiceRequests.marketId,
          displayName: voiceRequests.displayName,
          status: voiceRequests.status,
          requestedMode: voiceRequests.requestedMode,
          topic: voiceRequests.topic,
          queuePosition: voiceRequests.queuePosition,
          publicConsentConfirmedAt: voiceRequests.publicConsentConfirmedAt,
          declineReason: voiceRequests.declineReason,
          createdAt: voiceRequests.createdAt,
          updatedAt: voiceRequests.updatedAt,
        })
        .from(voiceRequests)
        .where(and(eq(voiceRequests.sessionId, session.id), eq(voiceRequests.status, 'WAITING')))
        .orderBy(asc(voiceRequests.queuePosition), asc(voiceRequests.createdAt))
        .catch((err) => {
          if (isMissingTableOrColumnError(err)) return [];
          throw err;
        }),
      db
        .select()
        .from(voiceSessions)
        .where(
          and(
            eq(voiceSessions.sessionId, session.id),
            inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
          ),
        )
        .orderBy(asc(voiceSessions.startedAt))
        .catch((err) => {
          if (isMissingTableOrColumnError(err)) return [];
          throw err;
        }),
    ]);

    const subIds = recentSubs.map((s) => s.id);
    const subItems = subIds.length
      ? await db.select().from(orderItems).where(inArray(orderItems.subOrderId, subIds))
      : [];
    const recentPurchases = recentSubs.map((s) => {
      const items = subItems.filter((it) => it.subOrderId === s.id);
      const first = items[0];
      return {
        id: s.id,
        customerMarketId: s.customerMarketId,
        productSummary: first
          ? `${first.quantity}× ${first.productName}${items.length > 1 ? ` +${items.length - 1} more` : ''}`
          : 'Order',
        status: s.status,
        createdAt: s.createdAt,
      };
    });

    const activeProduct = traderProducts.find((p) => p.id === session.activeProductId) ?? traderProducts[0] ?? null;
    const dailyHours = getEffectiveTraderStreamingHours(trader, settings);
    const streamingUsage = trader
      ? await getTraderStreamingUsageToday(trader.id, dailyHours)
      : null;
    const traderWithState = trader
      ? { ...trader, subscriptionState: computeTraderSubscriptionState(trader, settings, new Date(), streamingUsage ?? undefined) }
      : null;
    const entitlement = trader ? computeTraderVoiceEntitlement(trader, settings) : null;

    // Never expose encrypted stream keys or RTMPS credentials in API responses
    const {
      cloudflareStreamKeyEnc: _omitKey,
      cloudflareRtmpsUrl: _omitRtmps,
      cloudflareWhipUrl,
      ...safeSession
    } = session;

    const myVoiceRequest = actor
      ? queueRows.find((r) => r.userId === actor.userId) ?? null
      : null;
    const myVoiceSession = actor
      ? activeVoiceRows.find((vs) => vs.customerUserId === actor.userId) ?? null
      : null;

    // Hide private guest names/identities from unrelated customers if desired; expose mode & status clearly
    const visibleActiveVoiceSessions = isHostOrAdmin
      ? activeVoiceRows
      : activeVoiceRows.filter((vs) => vs.mode === 'PUBLIC' || (actor && vs.customerUserId === actor.userId));

    const streamingStatus = getHybridStreamingStatus();
    const cloudflarePlayback = buildCustomerCloudflareUrls(session);
    const monthKey = getMonthKey();
    const traderVoiceUsage = isHostOrAdmin && trader
      ? (
          await db
            .select()
            .from(voiceUsageRecords)
            .where(and(eq(voiceUsageRecords.traderId, trader.id), eq(voiceUsageRecords.monthKey, monthKey)))
            .limit(1)
            .catch((err) => {
              if (isMissingTableOrColumnError(err)) return [];
              throw err;
            })
        )[0] ?? null
      : null;

    res.json({
      session: safeSession,
      trader: traderWithState,
      products: traderProducts,
      activeProduct,
      participants,
      messages,
      recentPurchases,
      voiceRequests: isHostOrAdmin ? queueRows : queueRows.map((q) => ({ ...q, topic: '' })),
      activeVoiceSessions: visibleActiveVoiceSessions,
      myVoiceRequest,
      myVoiceSession,
      entitlement,
      traderVoiceUsage,
      streamingStatus,
      cloudflarePlayback,
      // WHIP ingest URL is returned strictly to the owning host trader
      cloudflareHostIngest: isOwningHost && cloudflareWhipUrl ? { whipUrl: cloudflareWhipUrl } : null,
      canJoinLive: isPrivileged,
      canParticipate: isPrivileged,
      activationRequired: Boolean(actor?.role === 'CUSTOMER' && activationFeeEnabled && !actor.customerProfile?.isActivated),
      activationFee: settings.customerActivationFee,
      streamingUsage,
      providerStatus: getLiveVideoProviderStatus(),
      politeReminderText: POLITE_VOICE_REMINDER_TEXT,
      voiceIdleGraceSeconds: Math.max(30, Number(settings.voiceIdleGraceSeconds ?? 90)),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load live session.');
  }
});

app.post('/api/live/sessions', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    if (trader.verificationStatus !== 'APPROVED') {
      res.status(403).json({ error: 'Your trader account must be approved before hosting live sessions.' });
      return;
    }
    const settings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const dailyHours = getEffectiveTraderStreamingHours(freshTrader, settings);
    const streamingUsage = await getTraderStreamingUsageToday(trader.id, dailyHours);
    const subState = computeTraderSubscriptionState(
      freshTrader || { ...trader, subscriptionRenewsAt: null },
      settings,
      new Date(),
      streamingUsage,
    );
    if (subState.isRestricted) {
      res.status(403).json({
        code: 'TRADER_SUBSCRIPTION_REQUIRED',
        subscriptionState: subState,
        error: subState.bannerMessage || `Daily pay-as-you-go pass (${settings.currencySymbol} ${subState.dailyRate}/day) required to go live.`,
      });
      return;
    }
    if (streamingUsage.streamingLimitReached) {
      res.status(403).json({
        code: 'DAILY_STREAM_LIMIT_REACHED',
        streamingUsage,
        subscriptionState: subState,
        error: `Daily live streaming limit reached (${streamingUsage.dailyStreamingHours}h/day). Your allowance resets automatically at midnight UTC so live streaming is never non-stop 24 hours.`,
      });
      return;
    }
    const schema = z.object({
      title: z.string().trim().min(3, 'Session title must be at least 3 characters.').max(120),
      announcement: z.string().max(240).optional(),
      activeProductId: z.string().optional().nullable(),
      recordingEnabled: z.boolean().optional(),
      requestedTier: z.enum(['STANDARD', 'PREMIUM']).optional(),
      voiceMaxParticipants: z.number().int().min(1).max(20).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const safeActiveProductId =
      body.activeProductId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.activeProductId)
        ? body.activeProductId
        : null;
    const titleGuard = detectRestrictedContactInfo(body.title);
    const annGuard = detectRestrictedContactInfo(body.announcement || '');
    if (titleGuard.blocked || annGuard.blocked) {
      res.status(400).json({
        code: 'CONTACT_BLOCKED',
        error:
          titleGuard.reason ||
          annGuard.reason ||
          'Phone numbers, WhatsApp, addresses, and off-app links are not allowed in live session titles or announcements.',
      });
      return;
    }

    const entitlement = computeTraderVoiceEntitlement(
      freshTrader || {
        premiumLiveEnabled: false,
        premiumLiveSuspended: false,
        premiumLiveExpiresAt: null,
        premiumVoiceCapacityOverride: null,
        customStreamingHoursOverride: null,
      },
      settings,
    );
    const streamTier: 'STANDARD' | 'PREMIUM' =
      body.requestedTier === 'PREMIUM' && entitlement.premiumEligible ? 'PREMIUM' : 'STANDARD';
    const allowedMax = streamTier === 'PREMIUM' ? entitlement.maxVoiceParticipants : Math.max(1, Number(settings.standardVoiceMaxParticipants ?? 1));
    const voiceMaxParticipants = Math.max(1, Math.min(allowedMax, body.voiceMaxParticipants ?? allowedMax));

    const streamingStatus = getHybridStreamingStatus();
    const supportsCloudflareCols = await hasLiveSessionColumnSafe('cloudflare_live_input_id');
    const roomName = `${trader.marketId.toLowerCase()}-${Date.now()}`;

    let provider: 'HYBRID_CLOUDFLARE' | 'LIVEKIT' | 'SIGNALING_ONLY' =
      streamingStatus.mode === 'HYBRID_CLOUDFLARE' && supportsCloudflareCols
        ? 'HYBRID_CLOUDFLARE'
        : streamingStatus.livekit.configured
          ? 'LIVEKIT'
          : 'SIGNALING_ONLY';
    let cfInput: Awaited<ReturnType<typeof createCloudflareLiveInput>> | null = null;
    if (streamingStatus.cloudflare.configured && supportsCloudflareCols) {
      cfInput = await createCloudflareLiveInput({
        metaName: `${trader.marketId} · ${body.title.trim()}`,
        recordingEnabled: Boolean(body.recordingEnabled),
        requireSignedUrls: streamingStatus.cloudflare.requireSignedUrls,
      });
      if (!cfInput.uid) {
        // Gracefully fall back to LiveKit SFU if Cloudflare input creation fails
        provider = streamingStatus.livekit.configured ? 'LIVEKIT' : 'SIGNALING_ONLY';
      }
    }

    const session = await insertLiveSessionSafe({
      traderId: trader.id,
      title: body.title.trim(),
      announcement: body.announcement?.trim() ?? '',
      pinnedAnnouncement: body.announcement?.trim() ?? '',
      provider,
      streamTier,
      roomName,
      activeProductId: safeActiveProductId,
      status: 'LIVE',
      recordingEnabled: Boolean(body.recordingEnabled),
      voiceMaxParticipants,
      cloudflareLiveInputId: cfInput?.uid ?? null,
      cloudflareWhipUrl: cfInput?.whipUrl ?? null,
      cloudflareWhepUrl: cfInput?.whepUrl ?? null,
      cloudflareHlsUrl: cfInput?.hlsUrl ?? null,
      cloudflareRtmpsUrl: cfInput?.rtmpsUrl ?? null,
      cloudflareStreamKeyEnc: cfInput?.streamKey ? encryptStreamSecret(cfInput.streamKey) : null,
      startedAt: new Date(),
    });

    await db
      .update(traderProfiles)
      .set({ isLive: true, isOnline: true })
      .where(eq(traderProfiles.id, trader.id))
      .catch((err) => console.warn('Could not mark trader isLive:', err));
    invalidateMarketplaceCache();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: 'LIVE_SESSION_STARTED',
      entityType: 'live_sessions',
      entityId: session.id,
      newValue: {
        provider,
        streamTier,
        voiceMaxParticipants,
        recordingEnabled: Boolean(body.recordingEnabled),
        cloudflareConfigured: Boolean(cfInput?.uid),
      },
    }).catch((err) => console.warn('Audit log skipped on live start:', err));

    const { cloudflareStreamKeyEnc: _k, cloudflareRtmpsUrl: _r, ...safeSession } = session;
    res.status(201).json({
      session: safeSession,
      streamingStatus,
      providerStatus: getLiveVideoProviderStatus(),
      cloudflareWarning: cfInput?.error || null,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to start live session.');
  }
});

app.post('/api/live/sessions/:id/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const sessionId = req.params.id;
    const isHost = actor.role === 'TRADER';

    // Enforce one-time customer activation fee only when Head Admin has it turned ON
    if (actor.role === 'CUSTOMER' && !actor.customerProfile?.isActivated) {
      const settings = await getSettings();
      if (settings.customerActivationFeeEnabled) {
        res.status(403).json({
          code: 'ACTIVATION_REQUIRED',
          activationFee: settings.customerActivationFee,
          error: `One-time activation (${settings.currencySymbol}${settings.customerActivationFee}) is required to talk to traders or join live conversations.`,
        });
        return;
      }
    }

    const marketId = actor.customerProfile?.marketId ?? actor.traderProfile?.marketId ?? null;

    await db
      .insert(liveParticipants)
      .values({
        sessionId,
        userId: actor.userId,
        marketId,
        displayName: actor.fullName,
        role: isHost ? 'HOST' : 'VIEWER',
        canSpeak: isHost,
        canVideo: isHost,
        isMuted: !isHost,
      })
      .onConflictDoUpdate({
        target: [liveParticipants.sessionId, liveParticipants.userId],
        set: { leftAt: null },
      });

    const [participant] = await db
      .select()
      .from(liveParticipants)
      .where(and(eq(liveParticipants.sessionId, sessionId), eq(liveParticipants.userId, actor.userId)))
      .limit(1);

    res.json({ participant });
  } catch (err) {
    handleRouteError(res, err, 'Failed to join live room.');
  }
});

// Mint short-lived LiveKit SFU token strictly enforcing hybrid cost rules, role, activation & audio-only guest voice
app.post('/api/live/sessions/:id/token', async (req, res) => {
  try {
    const actor = await resolveActorFromRequest(req);
    const session = await loadLiveSessionByIdSafe(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }

    const streamingStatus = getHybridStreamingStatus();
    const purpose = req.body?.purpose === 'VOICE_BRIDGE' ? 'VOICE_BRIDGE' : 'VIEW';
    const isHybridCloudflare = session.provider === 'HYBRID_CLOUDFLARE' && Boolean(session.cloudflareLiveInputId);

    // STRICT COST GUARD: In Hybrid Cloudflare mode, watch-only viewers & observers NEVER receive a LiveKit token!
    const isHostUser = Boolean(actor?.role === 'TRADER' && actor.traderProfile?.id === session.traderId);
    let activeGuestVoiceSession: typeof voiceSessions.$inferSelect | null = null;
    if (actor && actor.role === 'CUSTOMER') {
      const [vs] = await db
        .select()
        .from(voiceSessions)
        .where(
          and(
            eq(voiceSessions.sessionId, session.id),
            eq(voiceSessions.customerUserId, actor.userId),
            inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
          ),
        )
        .limit(1)
        .catch((err) => {
          if (isMissingTableOrColumnError(err)) return [];
          throw err;
        });
      activeGuestVoiceSession = vs ?? null;
    }

    if (isHybridCloudflare && !isHostUser && !activeGuestVoiceSession) {
      res.json({
        configured: false,
        provider: 'CLOUDFLARE_STREAM',
        reason: 'CLOUDFLARE_VIEWER_ONLY',
        note: 'Watching live broadcast. Interactive voice activates strictly when the trader approves your request to speak.',
      });
      return;
    }

    const videoStatus = getLiveVideoProviderStatus();
    if (!videoStatus.configured) {
      res.json({
        configured: false,
        provider: 'SIGNALING_ONLY',
        note: videoStatus.note,
      });
      return;
    }

    const trader = await loadTraderByIdSafe(session.traderId);
    const settings = await getSettings();
    const dailyHours = getEffectiveTraderStreamingHours(trader, settings);
    const streamingUsage = trader ? await getTraderStreamingUsageToday(trader.id, dailyHours) : null;
    const subState = trader
      ? computeTraderSubscriptionState(trader, settings, new Date(), streamingUsage ?? undefined)
      : null;

    // On-demand audio-only LiveKit voice token (15m TTL, video ALWAYS false!)
    if (purpose === 'VOICE_BRIDGE' || (isHybridCloudflare && activeGuestVoiceSession)) {
      if (isHostUser) {
        const hostToken = await createLiveKitVoiceToken({
          roomName: session.roomName,
          identity: actor!.userId,
          displayName: actor!.fullName,
          role: 'HOST',
          marketId: actor!.traderProfile?.marketId ?? null,
          mode: session.activeVoiceMode === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
          canPublishAudio: !subState?.isRestricted && !streamingUsage?.streamingLimitReached,
          isRoomAdmin: true,
        });
        if (!hostToken) {
          res.json({ configured: false, provider: 'SIGNALING_ONLY', note: videoStatus.note });
          return;
        }
        res.json({ configured: true, provider: 'LIVEKIT_VOICE', ...hostToken, role: 'HOST', isHost: true });
        return;
      }

      if (
        activeGuestVoiceSession &&
        actor?.customerProfile &&
        (actor.customerProfile.isActivated || !settings.customerActivationFeeEnabled)
      ) {
        const guestToken = await createLiveKitVoiceToken({
          roomName: session.roomName,
          identity: actor.userId,
          displayName: actor.fullName,
          role: 'VOICE_GUEST',
          marketId: actor.customerProfile.marketId ?? null,
          mode: activeGuestVoiceSession.mode === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
          canPublishAudio: !activeGuestVoiceSession.isMuted,
          isRoomAdmin: false,
        });
        if (!guestToken) {
          res.json({ configured: false, provider: 'SIGNALING_ONLY', note: videoStatus.note });
          return;
        }
        res.json({
          configured: true,
          provider: 'LIVEKIT_VOICE',
          ...guestToken,
          role: 'VOICE_GUEST',
          isHost: false,
          voiceSessionId: activeGuestVoiceSession.id,
          isMuted: activeGuestVoiceSession.isMuted,
          mode: activeGuestVoiceSession.mode,
        });
        return;
      }

      res.status(403).json({ error: 'Voice participation requires trader approval first.' });
      return;
    }

    // Fallback LiveKit video room mode (used when Cloudflare Stream credentials are not configured yet)
    let role: 'HOST' | 'SPEAKER' | 'VIEWER' | 'OBSERVER' = 'OBSERVER';
    let identity = `obs-${crypto.randomBytes(6).toString('hex')}`;
    let displayName = 'Guest Viewer';
    let marketId: string | null = null;
    let canPublishAudio = false;
    let canPublishVideo = false;
    let isHost = false;
    let isRoomAdmin = false;

    if (actor) {
      identity = actor.userId;
      displayName = actor.fullName;
      marketId = actor.customerProfile?.marketId ?? actor.traderProfile?.marketId ?? null;

      if (isHostUser) {
        role = 'HOST';
        isHost = true;
        if (!subState?.isRestricted && !streamingUsage?.streamingLimitReached && trader?.verificationStatus === 'APPROVED') {
          canPublishAudio = true;
          canPublishVideo = true;
          isRoomAdmin = true;
        }
      } else if (actor.role === 'MAIN_HEAD_ADMIN') {
        role = 'VIEWER';
        isRoomAdmin = false;
      } else if (actor.role === 'CUSTOMER' && (actor.customerProfile?.isActivated || !settings.customerActivationFeeEnabled)) {
        role = 'VIEWER';
        const [part] = await db
          .select()
          .from(liveParticipants)
          .where(and(eq(liveParticipants.sessionId, session.id), eq(liveParticipants.userId, actor.userId)))
          .limit(1);
        if (part?.isBlocked) {
          res.status(403).json({ error: 'You have been removed from this live session by the host.' });
          return;
        }
        if (activeGuestVoiceSession) {
          role = 'SPEAKER';
          canPublishAudio = !activeGuestVoiceSession.isMuted;
          canPublishVideo = false; // Customer camera ALWAYS disabled during voice participation
        } else if (part && part.canSpeak) {
          role = 'SPEAKER';
          canPublishAudio = Boolean(part.canSpeak && !part.isMuted);
          canPublishVideo = false;
        }
      }
    }

    const tokenPayload = await createLiveKitRoomToken({
      roomName: session.roomName,
      identity,
      displayName,
      role,
      marketId,
      canPublishAudio,
      canPublishVideo,
      isRoomAdmin,
    });

    if (!tokenPayload) {
      res.json({
        configured: false,
        provider: 'SIGNALING_ONLY',
        note: videoStatus.note,
      });
      return;
    }

    res.json({
      configured: true,
      provider: streamingStatus.mode === 'HYBRID_CLOUDFLARE' ? 'LIVEKIT_VOICE' : 'LIVEKIT',
      ...tokenPayload,
      role,
      isHost,
      isObserver: role === 'OBSERVER',
      traderRestricted: Boolean(subState?.isRestricted),
      streamingLimitReached: Boolean(streamingUsage?.streamingLimitReached),
      streamingUsage,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to generate live video token.');
  }
});

app.post('/api/live/sessions/:id/active-product', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ productId: z.string().uuid() });
    const body = schema.parse(req.body);
    const updated = await updateLiveSessionSafe(req.params.id, req.actor!.traderProfile!.id, {
      activeProductId: body.productId,
    });
    if (!updated) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const [product] = await db.select().from(products).where(eq(products.id, body.productId)).limit(1);
    broadcastToRoom(req.params.id, 'product:featured', { product });
    res.json({ session: updated, product });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update featured product.');
  }
});

app.post('/api/live/sessions/:id/status', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ status: z.enum(['LIVE', 'PAUSED', 'ENDED']) });
    const body = schema.parse(req.body);
    const trader = req.actor!.traderProfile!;
    const existingRaw = await loadLiveSessionByIdSafe(req.params.id);
    const existing = existingRaw && existingRaw.traderId === trader.id ? existingRaw : null;
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const now = new Date();
    const durationSeconds =
      body.status === 'ENDED' && existing.startedAt
        ? Math.max(0, Math.round((now.getTime() - new Date(existing.startedAt).getTime()) / 1000))
        : existing.streamDurationSeconds;

    const updated = await updateLiveSessionSafe(req.params.id, trader.id, {
      status: body.status,
      endedAt: body.status === 'ENDED' ? now : null,
      streamDurationSeconds: durationSeconds,
      ...(body.status === 'ENDED' ? { audioMixStatus: 'IDLE', livekitEgressId: null } : {}),
    });
    if (!updated) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    await db
      .update(traderProfiles)
      .set({ isLive: body.status === 'LIVE' })
      .where(eq(traderProfiles.id, trader.id))
      .catch(() => {});
    invalidateMarketplaceCache();

    if (body.status === 'ENDED') {
      const settings = await getSettings();
      // Finalize every open voice session so unused audio connections release immediately
      const openVoice = await db
        .select()
        .from(voiceSessions)
        .where(
          and(
            eq(voiceSessions.sessionId, existing.id),
            inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
          ),
        )
        .catch((err) => {
          if (isMissingTableOrColumnError(err)) return [];
          throw err;
        });
      for (const vs of openVoice) {
        await finalizeVoiceSessionRecord({
          voiceSession: vs,
          reason: 'BROADCAST_ENDED',
          settings,
        }).catch(() => {});
      }
      // Cancel remaining waiting queue requests cleanly
      await db
        .update(voiceRequests)
        .set({ status: 'ENDED', endedAt: now, updatedAt: now })
        .where(and(eq(voiceRequests.sessionId, existing.id), eq(voiceRequests.status, 'WAITING')))
        .catch((err) => {
          if (!isMissingTableOrColumnError(err)) throw err;
        });

      if (existing.livekitEgressId) {
        await stopLiveKitEgress(existing.livekitEgressId);
      }
      if (existing.cloudflareLiveInputId) {
        await deleteCloudflareLiveInput(existing.cloudflareLiveInputId);
      }
      const estimatedViewerMins = (Math.max(1, existing.viewerCount) * durationSeconds) / 60;
      await recordBroadcastCostSnapshot({
        traderId: trader.id,
        broadcastSeconds: durationSeconds,
        estimatedViewerMinutes: estimatedViewerMins,
        settings,
      }).catch((err) => {
        if (!isMissingTableOrColumnError(err)) console.warn('Broadcast cost snapshot skipped:', err);
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'TRADER',
        action: 'LIVE_SESSION_ENDED',
        entityType: 'live_sessions',
        entityId: existing.id,
        newValue: { durationSeconds, closedVoiceSessions: openVoice.length },
      });
    }

    broadcastToRoom(req.params.id, 'session:status', { status: body.status });
    const { cloudflareStreamKeyEnc: _k, cloudflareRtmpsUrl: _r, ...safeUpdated } = updated;
    res.json({ session: safeUpdated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update session status.');
  }
});

// ── Streaming Status, Pinned Announcements, Voice Queue & Privacy Switch ─────
const voiceRequestRateMap = new Map<string, number[]>();

app.get('/api/live/streaming-status', async (_req, res) => {
  res.json(getHybridStreamingStatus());
});

app.post('/api/live/sessions/:id/pin-announcement', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({ text: z.string().trim().max(240) });
    const body = schema.parse(req.body ?? {});
    const guard = detectRestrictedContactInfo(body.text);
    if (guard.blocked) {
      res.status(400).json({
        code: 'CONTACT_BLOCKED',
        error: guard.reason || 'Phone numbers, WhatsApp, addresses, and external links cannot be pinned.',
      });
      return;
    }
    const updated = await updateLiveSessionSafe(req.params.id, req.actor!.traderProfile!.id, {
      pinnedAnnouncement: body.text,
      announcement: body.text,
    });
    if (!updated) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    broadcastToRoom(req.params.id, 'announcement:pinned', { text: updated.pinnedAnnouncement || updated.announcement || '' });
    res.json({ pinnedAnnouncement: updated.pinnedAnnouncement || updated.announcement || '' });
  } catch (err) {
    handleRouteError(res, err, 'Failed to pin announcement.');
  }
});

app.post('/api/live/sessions/:id/voice-request', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    if (!actor.customerProfile?.isActivated) {
      const settings = await getSettings();
      if (settings.customerActivationFeeEnabled) {
        res.status(403).json({
          code: 'ACTIVATION_REQUIRED',
          error: `Please complete your one-time account activation (${settings.currencySymbol}${settings.customerActivationFee}) to request voice permission.`,
        });
        return;
      }
    }

    // Rate-limit: max 3 requests per minute per user
    const nowMs = Date.now();
    const recent = (voiceRequestRateMap.get(actor.userId) || []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= 3) {
      res.status(429).json({ error: 'Please wait a moment before sending another voice request.' });
      return;
    }
    recent.push(nowMs);
    voiceRequestRateMap.set(actor.userId, recent);

    const schema = z.object({
      requestedMode: z.enum(['PRIVATE', 'PUBLIC']).default('PRIVATE'),
      topic: z.string().trim().max(180).optional(),
    });
    const body = schema.parse(req.body ?? {});
    if (body.topic) {
      const guard = detectRestrictedContactInfo(body.topic);
      if (guard.blocked) {
        res.status(400).json({
          code: 'CONTACT_BLOCKED',
          error: guard.reason || 'Do not share phone numbers, WhatsApp, or addresses in voice requests.',
        });
        return;
      }
    }

    const [sessionRow] = await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.id, req.params.id))
      .limit(1);
    if (!sessionRow || sessionRow.status !== 'LIVE') {
      res.status(404).json({ error: 'This live market session is not currently active.' });
      return;
    }

    const [part] = await db
      .select()
      .from(liveParticipants)
      .where(and(eq(liveParticipants.sessionId, sessionRow.id), eq(liveParticipants.userId, actor.userId)))
      .limit(1);
    if (part?.isBlocked) {
      res.status(403).json({ error: 'You are blocked from requesting voice in this live room.' });
      return;
    }

    const [existingActive] = await db
      .select()
      .from(voiceSessions)
      .where(
        and(
          eq(voiceSessions.sessionId, sessionRow.id),
          eq(voiceSessions.customerUserId, actor.userId),
          inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
        ),
      )
      .limit(1);
    if (existingActive) {
      res.status(409).json({ error: 'You already have an active voice session with this trader.' });
      return;
    }

    const [existingWaiting] = await db
      .select()
      .from(voiceRequests)
      .where(
        and(
          eq(voiceRequests.sessionId, sessionRow.id),
          eq(voiceRequests.userId, actor.userId),
          eq(voiceRequests.status, 'WAITING'),
        ),
      )
      .limit(1);
    if (existingWaiting) {
      res.json({ request: existingWaiting, alreadyQueued: true });
      return;
    }

    const waitingBefore = await recomputeVoiceQueue(sessionRow.id);
    const [created] = await db
      .insert(voiceRequests)
      .values({
        sessionId: sessionRow.id,
        userId: actor.userId,
        marketId: actor.customerProfile?.marketId ?? 'CUSTOMER',
        displayName: actor.fullName,
        status: 'WAITING',
        requestedMode: body.requestedMode,
        topic: body.topic || '',
        queuePosition: waitingBefore.length + 1,
      })
      .returning();

    const updatedQueue = await recomputeVoiceQueue(sessionRow.id);
    broadcastToRoom(sessionRow.id, 'voice:request_created', { request: created });
    broadcastToRoom(sessionRow.id, 'voice:queue_updated', { queue: updatedQueue });

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: 'CUSTOMER',
      action: 'VOICE_REQUEST_CREATED',
      entityType: 'voice_requests',
      entityId: created.id,
      newValue: { sessionId: sessionRow.id, requestedMode: body.requestedMode, queuePosition: created.queuePosition },
    });

    res.status(201).json({ request: created, queue: updatedQueue });
  } catch (err) {
    handleRouteError(res, err, 'Failed to request permission to speak.');
  }
});

app.delete('/api/live/sessions/:id/voice-request', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const [cancelled] = await db
      .update(voiceRequests)
      .set({ status: 'CANCELLED', endedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(voiceRequests.sessionId, req.params.id),
          eq(voiceRequests.userId, actor.userId),
          eq(voiceRequests.status, 'WAITING'),
        ),
      )
      .returning();
    if (!cancelled) {
      res.status(404).json({ error: 'No pending voice request found.' });
      return;
    }
    const queue = await recomputeVoiceQueue(req.params.id);
    broadcastToRoom(req.params.id, 'voice:queue_updated', { queue });
    res.json({ ok: true, queue });
  } catch (err) {
    handleRouteError(res, err, 'Failed to cancel voice request.');
  }
});

app.post('/api/live/sessions/:id/voice-requests/:requestId/decide', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({
      action: z.enum(['APPROVE_PRIVATE', 'APPROVE_PUBLIC', 'DECLINE', 'KEEP_WAITING']),
      declineReason: z.string().trim().max(180).optional(),
    });
    const body = schema.parse(req.body ?? {});

    const [sessionRow] = await db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const [reqRow] = await db
      .select()
      .from(voiceRequests)
      .where(and(eq(voiceRequests.id, req.params.requestId), eq(voiceRequests.sessionId, sessionRow.id)))
      .limit(1);
    if (!reqRow) {
      res.status(404).json({ error: 'Voice request not found.' });
      return;
    }

    if (body.action === 'KEEP_WAITING') {
      const queue = await recomputeVoiceQueue(sessionRow.id);
      res.json({ ok: true, request: reqRow, queue });
      return;
    }

    const now = new Date();
    if (body.action === 'DECLINE') {
      const [declined] = await db
        .update(voiceRequests)
        .set({
          status: 'DECLINED',
          handledByUserId: req.actor!.userId,
          declineReason: body.declineReason || 'Trader declined your voice request.',
          endedAt: now,
          updatedAt: now,
        })
        .where(eq(voiceRequests.id, reqRow.id))
        .returning();
      const queue = await recomputeVoiceQueue(sessionRow.id);
      sendToUserInRoom(sessionRow.id, reqRow.userId, 'voice:declined', {
        requestId: reqRow.id,
        reason: declined.declineReason,
      });
      broadcastToRoom(sessionRow.id, 'voice:queue_updated', { queue });
      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'TRADER',
        action: 'VOICE_REQUEST_DECLINED',
        entityType: 'voice_requests',
        entityId: reqRow.id,
      });
      res.json({ ok: true, request: declined, queue });
      return;
    }

    // Backend-authoritative capacity enforcement (Standard vs Premium Trader Live)
    const settings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const entitlement = computeTraderVoiceEntitlement(
      freshTrader || {
        premiumLiveEnabled: false,
        premiumLiveSuspended: false,
        premiumLiveExpiresAt: null,
        premiumVoiceCapacityOverride: null,
        customStreamingHoursOverride: null,
      },
      settings,
    );
    const allowedMax =
      sessionRow.streamTier === 'PREMIUM' && entitlement.premiumEligible
        ? Math.min(sessionRow.voiceMaxParticipants, entitlement.maxVoiceParticipants)
        : Math.max(1, Number(settings.standardVoiceMaxParticipants ?? 1));

    const openSessions = await db
      .select()
      .from(voiceSessions)
      .where(
        and(
          eq(voiceSessions.sessionId, sessionRow.id),
          inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
        ),
      );
    if (openSessions.length >= allowedMax) {
      res.status(409).json({
        code: 'VOICE_CAPACITY_REACHED',
        maxParticipants: allowedMax,
        error: `Active voice limit reached (${openSessions.length}/${allowedMax}). End an active guest session${entitlement.premiumEligible ? '' : ' or upgrade to Premium Trader Live'} to approve the next customer.`,
      });
      return;
    }

    const mode: 'PRIVATE' | 'PUBLIC' = body.action === 'APPROVE_PUBLIC' ? 'PUBLIC' : 'PRIVATE';
    const [updatedReq] = await db
      .update(voiceRequests)
      .set({
        status: mode === 'PUBLIC' ? 'APPROVED_PUBLIC' : 'APPROVED_PRIVATE',
        handledByUserId: req.actor!.userId,
        updatedAt: now,
      })
      .where(eq(voiceRequests.id, reqRow.id))
      .returning();

    // Always start guest muted until trader explicitly activates their mic!
    const [createdVoice] = await db
      .insert(voiceSessions)
      .values({
        sessionId: sessionRow.id,
        traderId: trader.id,
        customerUserId: reqRow.userId,
        customerMarketId: reqRow.marketId,
        customerName: reqRow.displayName,
        requestId: reqRow.id,
        mode,
        status: 'MUTED',
        isMuted: true,
        lastModeSwitchAt: now,
        lastHeartbeatAt: now,
        startedAt: now,
      })
      .returning();

    await db
      .update(liveSessions)
      .set({
        activeVoiceMode: mode,
        audioMixStatus: mode === 'PUBLIC' ? 'MIXING_PUBLIC' : 'PRIVATE_ONLY',
      })
      .where(eq(liveSessions.id, sessionRow.id));

    await db
      .update(liveParticipants)
      .set({ canSpeak: true, canVideo: false, isMuted: true, role: 'SPEAKER', handRaised: false, speakRequested: false })
      .where(and(eq(liveParticipants.sessionId, sessionRow.id), eq(liveParticipants.userId, reqRow.userId)));

    if (mode === 'PRIVATE') {
      await enforcePrivateVoiceIsolation({
        roomName: sessionRow.roomName,
        hostIdentity: req.actor!.userId,
        privateSpeakerIdentity: reqRow.userId,
      });
    }

    const queue = await recomputeVoiceQueue(sessionRow.id);
    sendToUserInRoom(sessionRow.id, reqRow.userId, 'voice:approved', {
      voiceSession: createdVoice,
      mode,
    });
    broadcastToRoom(sessionRow.id, 'voice:session_started', { voiceSession: createdVoice });
    broadcastToRoom(sessionRow.id, 'voice:queue_updated', { queue });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: mode === 'PUBLIC' ? 'VOICE_APPROVED_PUBLIC' : 'VOICE_APPROVED_PRIVATE',
      entityType: 'voice_sessions',
      entityId: createdVoice.id,
      newValue: { sessionId: sessionRow.id, customerUserId: reqRow.userId, mode },
    });

    res.status(201).json({ ok: true, request: updatedReq, voiceSession: createdVoice, queue });
  } catch (err) {
    handleRouteError(res, err, 'Failed to process voice request.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/:voiceSessionId/mode', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({
      mode: z.enum(['PRIVATE', 'PUBLIC']),
      traderConfirmedPublic: z.boolean().optional(),
    });
    const body = schema.parse(req.body ?? {});

    const [sessionRow] = await db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }

    const [vs] = await db
      .select()
      .from(voiceSessions)
      .where(and(eq(voiceSessions.id, req.params.voiceSessionId), eq(voiceSessions.sessionId, sessionRow.id)))
      .limit(1);
    if (!vs || vs.status === 'ENDED') {
      res.status(404).json({ error: 'Active voice session not found.' });
      return;
    }

    if (vs.mode === 'PRIVATE' && body.mode === 'PUBLIC' && !body.traderConfirmedPublic) {
      res.status(400).json({
        code: 'CONFIRM_PUBLIC_REQUIRED',
        error: 'Please confirm that this customer conversation will become audible to all viewers before switching to Public mode.',
      });
      return;
    }

    const now = new Date();
    const elapsed = Math.max(0, Math.round((now.getTime() - new Date(vs.lastModeSwitchAt).getTime()) / 1000));
    const nextPriv = vs.privateSeconds + (vs.mode === 'PRIVATE' ? elapsed : 0);
    const nextPub = vs.publicSeconds + (vs.mode === 'PUBLIC' ? elapsed : 0);

    const [updated] = await db
      .update(voiceSessions)
      .set({
        mode: body.mode,
        privateSeconds: nextPriv,
        publicSeconds: nextPub,
        totalSeconds: nextPriv + nextPub,
        lastModeSwitchAt: now,
      })
      .where(eq(voiceSessions.id, vs.id))
      .returning();

    await db
      .update(liveSessions)
      .set({
        activeVoiceMode: body.mode,
        audioMixStatus: body.mode === 'PUBLIC' ? 'MIXING_PUBLIC' : 'PRIVATE_ONLY',
      })
      .where(eq(liveSessions.id, sessionRow.id));

    await updateLiveKitVoiceParticipant({
      roomName: sessionRow.roomName,
      targetIdentity: vs.customerUserId,
      canPublishAudio: !updated.isMuted,
      mode: body.mode,
    });

    if (body.mode === 'PRIVATE') {
      await enforcePrivateVoiceIsolation({
        roomName: sessionRow.roomName,
        hostIdentity: req.actor!.userId,
        privateSpeakerIdentity: vs.customerUserId,
      });
    }

    broadcastToRoom(sessionRow.id, 'voice:mode_changed', {
      voiceSessionId: updated.id,
      customerUserId: updated.customerUserId,
      mode: body.mode,
      notice:
        body.mode === 'PUBLIC'
          ? `${updated.customerName} is now in PUBLIC voice mode.`
          : 'Voice session switched back to PRIVATE mode.',
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: body.mode === 'PUBLIC' ? 'VOICE_SWITCHED_PUBLIC' : 'VOICE_SWITCHED_PRIVATE',
      entityType: 'voice_sessions',
      entityId: updated.id,
      previousValue: { mode: vs.mode },
      newValue: { mode: body.mode },
    });

    res.json({ ok: true, voiceSession: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to switch voice privacy mode.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/:voiceSessionId/consent-public', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const [vs] = await db
      .select()
      .from(voiceSessions)
      .where(
        and(
          eq(voiceSessions.id, req.params.voiceSessionId),
          eq(voiceSessions.sessionId, req.params.id),
          eq(voiceSessions.customerUserId, req.actor!.userId),
        ),
      )
      .limit(1);
    if (!vs || !vs.requestId) {
      res.status(404).json({ error: 'Voice session not found.' });
      return;
    }
    const now = new Date();
    await db
      .update(voiceRequests)
      .set({ publicConsentConfirmedAt: now, updatedAt: now })
      .where(eq(voiceRequests.id, vs.requestId));
    broadcastToRoom(req.params.id, 'voice:consent_confirmed', {
      voiceSessionId: vs.id,
      customerUserId: req.actor!.userId,
      confirmedAt: now.toISOString(),
    });
    res.json({ ok: true, confirmedAt: now.toISOString() });
  } catch (err) {
    handleRouteError(res, err, 'Failed to confirm public audio consent.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/:voiceSessionId/mic', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({ muted: z.boolean() });
    const body = schema.parse(req.body ?? {});

    const [sessionRow] = await db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const [vs] = await db
      .select()
      .from(voiceSessions)
      .where(and(eq(voiceSessions.id, req.params.voiceSessionId), eq(voiceSessions.sessionId, sessionRow.id)))
      .limit(1);
    if (!vs || vs.status === 'ENDED') {
      res.status(404).json({ error: 'Active voice session not found.' });
      return;
    }

    // Enforce max concurrent unmuted speakers on Premium Trader Live
    if (!body.muted) {
      const settings = await getSettings();
      const freshTrader = await loadTraderByIdSafe(trader.id);
      const entitlement = computeTraderVoiceEntitlement(
        freshTrader || {
          premiumLiveEnabled: false,
          premiumLiveSuspended: false,
          premiumLiveExpiresAt: null,
          premiumVoiceCapacityOverride: null,
          customStreamingHoursOverride: null,
        },
        settings,
      );
      const openUnmuted = await db
        .select({ id: voiceSessions.id })
        .from(voiceSessions)
        .where(
          and(
            eq(voiceSessions.sessionId, sessionRow.id),
            eq(voiceSessions.status, 'ACTIVE'),
            eq(voiceSessions.isMuted, false),
          ),
        );
      if (openUnmuted.filter((r) => r.id !== vs.id).length >= entitlement.maxConcurrentSpeakers) {
        res.status(409).json({
          error: `Up to ${entitlement.maxConcurrentSpeakers} guest microphone(s) can be unmuted simultaneously on your plan. Mute another speaker first.`,
        });
        return;
      }
    }

    const [updated] = await db
      .update(voiceSessions)
      .set({
        isMuted: body.muted,
        status: body.muted ? 'MUTED' : 'ACTIVE',
      })
      .where(eq(voiceSessions.id, vs.id))
      .returning();

    await db
      .update(liveParticipants)
      .set({ isMuted: body.muted })
      .where(and(eq(liveParticipants.sessionId, sessionRow.id), eq(liveParticipants.userId, vs.customerUserId)));

    await updateLiveKitVoiceParticipant({
      roomName: sessionRow.roomName,
      targetIdentity: vs.customerUserId,
      canPublishAudio: !body.muted,
      mode: vs.mode === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    });

    broadcastToRoom(sessionRow.id, 'voice:mic_updated', {
      voiceSessionId: updated.id,
      customerUserId: updated.customerUserId,
      isMuted: updated.isMuted,
      status: updated.status,
    });

    res.json({ ok: true, voiceSession: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update speaker microphone.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/:voiceSessionId/reminder', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const [sessionRow] = await db
      .select({ id: liveSessions.id })
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const [vs] = await db
      .select()
      .from(voiceSessions)
      .where(and(eq(voiceSessions.id, req.params.voiceSessionId), eq(voiceSessions.sessionId, sessionRow.id)))
      .limit(1);
    if (!vs || vs.status === 'ENDED') {
      res.status(404).json({ error: 'Active voice session not found.' });
      return;
    }
    const now = new Date();
    const [updated] = await db
      .update(voiceSessions)
      .set({ reminderCount: vs.reminderCount + 1, lastReminderAt: now })
      .where(eq(voiceSessions.id, vs.id))
      .returning();

    sendToUserInRoom(sessionRow.id, vs.customerUserId, 'voice:reminder_sent', {
      voiceSessionId: vs.id,
      message: POLITE_VOICE_REMINDER_TEXT,
      sentAt: now.toISOString(),
    });
    res.json({ ok: true, message: POLITE_VOICE_REMINDER_TEXT, reminderCount: updated.reminderCount });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send reminder.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/:voiceSessionId/end', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actor = req.actor!;
    const [vs] = await db
      .select()
      .from(voiceSessions)
      .where(and(eq(voiceSessions.id, req.params.voiceSessionId), eq(voiceSessions.sessionId, req.params.id)))
      .limit(1);
    if (!vs || vs.status === 'ENDED') {
      res.status(404).json({ error: 'Active voice session not found.' });
      return;
    }

    const isHost = actor.role === 'TRADER' && actor.traderProfile?.id === vs.traderId;
    const isOwnerCustomer = actor.userId === vs.customerUserId;
    if (!isHost && !isOwnerCustomer) {
      res.status(403).json({ error: 'Only the host trader or speaking customer can end this voice session.' });
      return;
    }

    const settings = await getSettings();
    const finalized = await finalizeVoiceSessionRecord({
      voiceSession: vs,
      reason: isHost ? 'TRADER_ENDED' : 'CUSTOMER_LEFT',
      settings,
    });

    await db
      .update(liveParticipants)
      .set({ canSpeak: false, canVideo: false, isMuted: true, role: 'VIEWER' })
      .where(and(eq(liveParticipants.sessionId, vs.sessionId), eq(liveParticipants.userId, vs.customerUserId)));

    const remaining = await db
      .select({ id: voiceSessions.id, mode: voiceSessions.mode })
      .from(voiceSessions)
      .where(
        and(
          eq(voiceSessions.sessionId, vs.sessionId),
          inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
        ),
      );
    await db
      .update(liveSessions)
      .set({
        audioMixStatus: remaining.some((r) => r.mode === 'PUBLIC')
          ? 'MIXING_PUBLIC'
          : remaining.length > 0
            ? 'PRIVATE_ONLY'
            : 'IDLE',
      })
      .where(eq(liveSessions.id, vs.sessionId));

    const queue = await recomputeVoiceQueue(vs.sessionId);
    broadcastToRoom(vs.sessionId, 'voice:session_ended', {
      voiceSessionId: finalized.id,
      customerUserId: finalized.customerUserId,
      reason: finalized.endedReason,
      politeMessage: isHost
        ? 'Thank you for speaking with the trader. Your microphone has been turned off.'
        : 'You left the voice conversation.',
    });
    broadcastToRoom(vs.sessionId, 'voice:queue_updated', { queue });

    await logAuditEvent({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'VOICE_SESSION_ENDED',
      entityType: 'voice_sessions',
      entityId: finalized.id,
      newValue: {
        reason: finalized.endedReason,
        privateSeconds: finalized.privateSeconds,
        publicSeconds: finalized.publicSeconds,
        totalSeconds: finalized.totalSeconds,
      },
    });

    res.json({ ok: true, voiceSession: finalized, queue });
  } catch (err) {
    handleRouteError(res, err, 'Failed to end voice session.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/end-all', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const [sessionRow] = await db
      .select({ id: liveSessions.id })
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    const settings = await getSettings();
    const open = await db
      .select()
      .from(voiceSessions)
      .where(
        and(
          eq(voiceSessions.sessionId, sessionRow.id),
          inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING']),
        ),
      );
    for (const vs of open) {
      await finalizeVoiceSessionRecord({ voiceSession: vs, reason: 'TRADER_ENDED', settings });
      broadcastToRoom(sessionRow.id, 'voice:session_ended', {
        voiceSessionId: vs.id,
        customerUserId: vs.customerUserId,
        reason: 'TRADER_ENDED',
        politeMessage: 'The trader ended the group voice session. Thank you for participating.',
      });
    }
    await db
      .update(liveSessions)
      .set({ audioMixStatus: 'IDLE' })
      .where(eq(liveSessions.id, sessionRow.id));
    await db
      .update(liveParticipants)
      .set({ canSpeak: false, canVideo: false, isMuted: true, role: 'VIEWER' })
      .where(and(eq(liveParticipants.sessionId, sessionRow.id), eq(liveParticipants.role, 'SPEAKER')));

    res.json({ ok: true, endedCount: open.length });
  } catch (err) {
    handleRouteError(res, err, 'Failed to end all voice sessions.');
  }
});

app.post('/api/live/sessions/:id/voice-sessions/next', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({
      endVoiceSessionId: z.string().uuid().optional(),
      mode: z.enum(['PRIVATE', 'PUBLIC']).default('PRIVATE'),
    });
    const body = schema.parse(req.body ?? {});

    const [sessionRow] = await db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.id, req.params.id), eq(liveSessions.traderId, trader.id)))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }

    const settings = await getSettings();
    if (body.endVoiceSessionId) {
      const [current] = await db
        .select()
        .from(voiceSessions)
        .where(and(eq(voiceSessions.id, body.endVoiceSessionId), eq(voiceSessions.sessionId, sessionRow.id)))
        .limit(1);
      if (current && current.status !== 'ENDED') {
        await finalizeVoiceSessionRecord({ voiceSession: current, reason: 'TRADER_NEXT', settings });
        broadcastToRoom(sessionRow.id, 'voice:session_ended', {
          voiceSessionId: current.id,
          customerUserId: current.customerUserId,
          reason: 'TRADER_NEXT',
          politeMessage: 'Thank you for your question! The trader is moving to the next customer in the queue.',
        });
      }
    }

    const queue = await recomputeVoiceQueue(sessionRow.id);
    const nextReq = queue[0];
    if (!nextReq) {
      res.json({ ok: true, nextVoiceSession: null, queue: [], message: 'No waiting customers in the queue.' });
      return;
    }

    const now = new Date();
    await db
      .update(voiceRequests)
      .set({
        status: body.mode === 'PUBLIC' ? 'APPROVED_PUBLIC' : 'APPROVED_PRIVATE',
        handledByUserId: req.actor!.userId,
        updatedAt: now,
      })
      .where(eq(voiceRequests.id, nextReq.id));

    const [nextVoice] = await db
      .insert(voiceSessions)
      .values({
        sessionId: sessionRow.id,
        traderId: trader.id,
        customerUserId: nextReq.userId,
        customerMarketId: nextReq.marketId,
        customerName: nextReq.displayName,
        requestId: nextReq.id,
        mode: body.mode,
        status: 'MUTED',
        isMuted: true,
        lastModeSwitchAt: now,
        lastHeartbeatAt: now,
        startedAt: now,
      })
      .returning();

    const updatedQueue = await recomputeVoiceQueue(sessionRow.id);
    sendToUserInRoom(sessionRow.id, nextReq.userId, 'voice:approved', { voiceSession: nextVoice, mode: body.mode });
    broadcastToRoom(sessionRow.id, 'voice:session_started', { voiceSession: nextVoice });
    broadcastToRoom(sessionRow.id, 'voice:queue_updated', { queue: updatedQueue });

    res.json({ ok: true, nextVoiceSession: nextVoice, queue: updatedQueue });
  } catch (err) {
    handleRouteError(res, err, 'Failed to move to next customer.');
  }
});

app.post('/api/live/sessions/:id/capacity', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({ voiceMaxParticipants: z.number().int().min(1).max(20) });
    const body = schema.parse(req.body ?? {});

    const settings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const entitlement = computeTraderVoiceEntitlement(
      freshTrader || {
        premiumLiveEnabled: false,
        premiumLiveSuspended: false,
        premiumLiveExpiresAt: null,
        premiumVoiceCapacityOverride: null,
        customStreamingHoursOverride: null,
      },
      settings,
    );
    const clamped = Math.max(1, Math.min(entitlement.maxVoiceParticipants, body.voiceMaxParticipants));

    const updated = await updateLiveSessionSafe(req.params.id, trader.id, { voiceMaxParticipants: clamped });
    if (!updated) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }
    broadcastToRoom(req.params.id, 'voice:capacity_updated', { voiceMaxParticipants: clamped });
    res.json({ ok: true, voiceMaxParticipants: clamped, entitlement });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update voice capacity.');
  }
});

app.post('/api/live/sessions/:id/egress', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({ action: z.enum(['START', 'STOP']) });
    const body = schema.parse(req.body ?? {});

    const sessionRaw = await loadLiveSessionByIdSafe(req.params.id);
    const sessionRow = sessionRaw && sessionRaw.traderId === trader.id ? sessionRaw : null;
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }

    if (body.action === 'STOP') {
      if (sessionRow.livekitEgressId) {
        await stopLiveKitEgress(sessionRow.livekitEgressId);
      }
      await db
        .update(liveSessions)
        .set({ livekitEgressId: null, audioMixStatus: 'IDLE' })
        .where(eq(liveSessions.id, sessionRow.id));
      res.json({ ok: true, audioMixStatus: 'IDLE' });
      return;
    }

    const streamKey = decryptStreamSecret(sessionRow.cloudflareStreamKeyEnc);
    if (!sessionRow.cloudflareRtmpsUrl || !streamKey) {
      res.status(400).json({ error: 'Server audio relay is not configured for this session. Browser audio mixing is used instead.' });
      return;
    }
    const result = await startLiveKitEgressToCloudflare({
      roomName: sessionRow.roomName,
      rtmpsUrl: sessionRow.cloudflareRtmpsUrl,
      streamKey,
    });
    if (!result.egressId) {
      await db.update(liveSessions).set({ audioMixStatus: 'FAILED' }).where(eq(liveSessions.id, sessionRow.id));
      res.status(502).json({ error: result.error || 'Could not start live audio relay.' });
      return;
    }
    await db
      .update(liveSessions)
      .set({ livekitEgressId: result.egressId, audioMixStatus: 'MIXING_PUBLIC' })
      .where(eq(liveSessions.id, sessionRow.id));
    res.json({ ok: true, egressId: result.egressId, audioMixStatus: 'MIXING_PUBLIC' });
  } catch (err) {
    handleRouteError(res, err, 'Failed to manage live audio relay.');
  }
});

// ── Trader Voice Usage & Premium Trader Live Subscription ────────────────────
app.get('/api/trader/voice-usage', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const settings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const entitlement = computeTraderVoiceEntitlement(
      freshTrader || {
        premiumLiveEnabled: false,
        premiumLiveSuspended: false,
        premiumLiveExpiresAt: null,
        premiumVoiceCapacityOverride: null,
        customStreamingHoursOverride: null,
      },
      settings,
    );
    const monthKey = typeof req.query['monthKey'] === 'string' && /^\d{4}-\d{2}$/.test(req.query['monthKey'])
      ? req.query['monthKey']
      : getMonthKey();

    const [usage] = await db
      .select()
      .from(voiceUsageRecords)
      .where(and(eq(voiceUsageRecords.traderId, trader.id), eq(voiceUsageRecords.monthKey, monthKey)))
      .limit(1)
      .catch((err) => {
        if (isMissingTableOrColumnError(err)) return [];
        throw err;
      });

    res.json({
      monthKey,
      entitlement,
      usage: usage ?? {
        monthKey,
        privateMinutes: '0.00',
        publicMinutes: '0.00',
        totalMinutes: '0.00',
        sessionCount: 0,
        cloudflareBroadcastMinutes: '0.00',
        cloudflareDeliveryMinutes: '0.00',
        estimatedLivekitUsd: '0.0000',
        estimatedCloudflareUsd: '0.0000',
        providerReportedLivekitUsd: null,
        providerReportedCloudflareUsd: null,
      },
      currencySymbol: settings.currencySymbol,
      needsReceiptEmail: !isValidPublicEmail(req.actor!.email),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load trader voice usage.');
  }
});

app.post('/api/trader/premium-live/subscribe', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const settings = await getSettings();
    if (!settings.premiumLiveEnabled) {
      res.status(403).json({ error: 'Premium Trader Live is currently disabled by the platform administrator.' });
      return;
    }
    const schema = z
      .object({
        channels: PAYSTACK_CHANNELS_SCHEMA,
        receiptEmail: z.string().trim().email('Please enter a valid email address for your receipt.').optional().or(z.literal('')),
      })
      .optional();
    const body = schema.parse(req.body ?? {});
    const channels = normalizeChannels(body?.channels);
    const checkoutEmail = body?.receiptEmail && body.receiptEmail.length > 0 ? body.receiptEmail : req.actor!.email;

    const amount = Number(settings.premiumTraderDailyRate ?? '15.00');
    const days = Math.max(1, Number(settings.premiumSubscriptionDays ?? 30));
    const paymentRef = await generateRef('PRM');
    const idempotencyKey = `prm-${trader.id}-${Date.now()}`;

    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: checkoutEmail,
      amount,
      currency: settings.currencyCode,
      purpose: 'PREMIUM_LIVE_SUBSCRIPTION',
      channels,
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        traderId: trader.id,
        traderMarketId: trader.marketId,
        days,
        plan: 'PREMIUM_TRADER_LIVE',
      },
    });

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        userId: req.actor!.userId,
        purpose: 'PREMIUM_LIVE_SUBSCRIPTION',
        provider: initResult.provider,
        amount: amount.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: `Premium Trader Live (${settings.currencySymbol} ${amount.toFixed(2)} for ${days === 1 ? '1 day' : `${days} days`} · ${settings.premiumStreamingHours ?? 6} hrs/day streaming, up to ${settings.premiumVoiceMaxParticipants} voice guests). ${initResult.note || ''}`.trim(),
      })
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: 'PREMIUM_LIVE_PAYMENT_INITIATED',
      entityType: 'payments',
      entityId: paymentRef,
      newValue: { amount: amount.toFixed(2), days, mode: initResult.mode },
    });

    res.status(201).json({ payment, paymentInit: initResult, amount: amount.toFixed(2), days, currencySymbol: settings.currencySymbol });
  } catch (err) {
    handleRouteError(res, err, 'Failed to start Premium Trader Live subscription payment.');
  }
});

// ── Head Admin Voice Cost Monitoring & Premium Trader Management ─────────────
app.get('/api/admin/voice-cost-overview', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const settings = await getSettings();
    const monthKey = typeof req.query['monthKey'] === 'string' && /^\d{4}-\d{2}$/.test(req.query['monthKey'])
      ? req.query['monthKey']
      : getMonthKey();

    const [usageRows, activeVoiceRows, tradersList] = await Promise.all([
      db.select().from(voiceUsageRecords).where(eq(voiceUsageRecords.monthKey, monthKey)),
      db
        .select({ id: voiceSessions.id, sessionId: voiceSessions.sessionId, traderId: voiceSessions.traderId, mode: voiceSessions.mode })
        .from(voiceSessions)
        .where(inArray(voiceSessions.status, ['ACTIVE', 'MUTED', 'RECONNECTING'])),
      db
        .select({
          id: traderProfiles.id,
          marketId: traderProfiles.marketId,
          businessName: traderProfiles.businessName,
          verificationStatus: traderProfiles.verificationStatus,
          subscriptionStatus: traderProfiles.subscriptionStatus,
          subscriptionRenewsAt: traderProfiles.subscriptionRenewsAt,
          premiumLiveEnabled: traderProfiles.premiumLiveEnabled,
          premiumLiveSuspended: traderProfiles.premiumLiveSuspended,
          premiumLiveExpiresAt: traderProfiles.premiumLiveExpiresAt,
          premiumVoiceCapacityOverride: traderProfiles.premiumVoiceCapacityOverride,
          customStreamingHoursOverride: traderProfiles.customStreamingHoursOverride,
        })
        .from(traderProfiles)
        .orderBy(asc(traderProfiles.businessName)),
    ]);

    const traderMap = new Map(tradersList.map((t) => [t.id, t]));
    let totalPrivateMin = 0;
    let totalPublicMin = 0;
    let totalVoiceMin = 0;
    let totalSessions = 0;
    let totalCfBroadcastMin = 0;
    let totalCfDeliveryMin = 0;
    let totalEstLkUsd = 0;
    let totalEstCfUsd = 0;
    let totalActualLkUsd = 0;
    let totalActualCfUsd = 0;
    let hasActualLk = false;
    let hasActualCf = false;

    const perTrader = usageRows.map((u) => {
      const priv = Number(u.privateMinutes);
      const pub = Number(u.publicMinutes);
      const tot = Number(u.totalMinutes);
      const lkEst = Number(u.estimatedLivekitUsd);
      const cfEst = Number(u.estimatedCloudflareUsd);
      totalPrivateMin += priv;
      totalPublicMin += pub;
      totalVoiceMin += tot;
      totalSessions += u.sessionCount;
      totalCfBroadcastMin += Number(u.cloudflareBroadcastMinutes);
      totalCfDeliveryMin += Number(u.cloudflareDeliveryMinutes);
      totalEstLkUsd += lkEst;
      totalEstCfUsd += cfEst;
      if (u.providerReportedLivekitUsd !== null) {
        hasActualLk = true;
        totalActualLkUsd += Number(u.providerReportedLivekitUsd);
      }
      if (u.providerReportedCloudflareUsd !== null) {
        hasActualCf = true;
        totalActualCfUsd += Number(u.providerReportedCloudflareUsd);
      }
      const tr = traderMap.get(u.traderId);
      return {
        ...u,
        businessName: tr?.businessName || 'Trader',
        marketId: tr?.marketId || '',
        avgDurationMin: u.sessionCount > 0 ? Number((tot / u.sessionCount).toFixed(2)) : 0,
      };
    });

    const fx = Number(settings.usdToGhsRate ?? '15.50');
    const totalEstUsd = totalEstLkUsd + totalEstCfUsd;

    res.json({
      monthKey,
      streamingStatus: getHybridStreamingStatus(),
      totals: {
        privateMinutes: Number(totalPrivateMin.toFixed(2)),
        publicMinutes: Number(totalPublicMin.toFixed(2)),
        totalMinutes: Number(totalVoiceMin.toFixed(2)),
        sessionCount: totalSessions,
        avgDurationMin: totalSessions > 0 ? Number((totalVoiceMin / totalSessions).toFixed(2)) : 0,
        activeVoiceParticipants: activeVoiceRows.length,
        cloudflareBroadcastMinutes: Number(totalCfBroadcastMin.toFixed(2)),
        cloudflareDeliveryMinutes: Number(totalCfDeliveryMin.toFixed(2)),
        estimatedLivekitUsd: Number(totalEstLkUsd.toFixed(4)),
        estimatedCloudflareUsd: Number(totalEstCfUsd.toFixed(4)),
        estimatedTotalUsd: Number(totalEstUsd.toFixed(4)),
        estimatedTotalGhs: Number((totalEstUsd * fx).toFixed(2)),
        providerReportedLivekitUsd: hasActualLk ? Number(totalActualLkUsd.toFixed(4)) : null,
        providerReportedCloudflareUsd: hasActualCf ? Number(totalActualCfUsd.toFixed(4)) : null,
        usdToGhsRate: fx,
      },
      perTrader,
      traders: tradersList.map((t) => ({
        ...t,
        entitlement: computeTraderVoiceEntitlement(t, settings),
      })),
      currencySymbol: settings.currencySymbol,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load voice & streaming cost overview.');
  }
});

app.post('/api/admin/voice-cost-overview/provider-actuals', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      traderId: z.string().uuid(),
      monthKey: z.string().regex(/^\d{4}-\d{2}$/),
      providerReportedLivekitUsd: z.number().min(0).max(100000).nullable().optional(),
      providerReportedCloudflareUsd: z.number().min(0).max(100000).nullable().optional(),
    });
    const body = schema.parse(req.body ?? {});

    await db
      .insert(voiceUsageRecords)
      .values({
        traderId: body.traderId,
        monthKey: body.monthKey,
        providerReportedLivekitUsd: body.providerReportedLivekitUsd != null ? body.providerReportedLivekitUsd.toFixed(4) : null,
        providerReportedCloudflareUsd: body.providerReportedCloudflareUsd != null ? body.providerReportedCloudflareUsd.toFixed(4) : null,
      })
      .onConflictDoUpdate({
        target: [voiceUsageRecords.traderId, voiceUsageRecords.monthKey],
        set: {
          ...(body.providerReportedLivekitUsd !== undefined
            ? { providerReportedLivekitUsd: body.providerReportedLivekitUsd != null ? body.providerReportedLivekitUsd.toFixed(4) : null }
            : {}),
          ...(body.providerReportedCloudflareUsd !== undefined
            ? { providerReportedCloudflareUsd: body.providerReportedCloudflareUsd != null ? body.providerReportedCloudflareUsd.toFixed(4) : null }
            : {}),
          updatedAt: new Date(),
        },
      });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'VOICE_PROVIDER_ACTUALS_RECORDED',
      entityType: 'voice_usage_records',
      entityId: `${body.traderId}:${body.monthKey}`,
      newValue: body as Record<string, unknown>,
    });

    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to save provider-reported costs.');
  }
});

app.post('/api/admin/traders/:traderId/premium-live', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      premiumLiveEnabled: z.boolean().optional(),
      premiumLiveSuspended: z.boolean().optional(),
      extendDays: z.number().int().min(1).max(365).optional(),
      premiumVoiceCapacityOverride: z.number().int().min(1).max(20).nullable().optional(),
    });
    const body = schema.parse(req.body ?? {});

    const [trader] = await db
      .select()
      .from(traderProfiles)
      .where(eq(traderProfiles.id, req.params.traderId))
      .limit(1);
    if (!trader) {
      res.status(404).json({ error: 'Trader not found.' });
      return;
    }

    let nextExpiry = trader.premiumLiveExpiresAt;
    if (body.extendDays) {
      const base = nextExpiry && new Date(nextExpiry).getTime() > Date.now() ? new Date(nextExpiry) : new Date();
      nextExpiry = new Date(base.getTime() + body.extendDays * 86_400_000);
    }

    const [updated] = await db
      .update(traderProfiles)
      .set({
        ...(body.premiumLiveEnabled !== undefined ? { premiumLiveEnabled: body.premiumLiveEnabled } : {}),
        ...(body.premiumLiveSuspended !== undefined ? { premiumLiveSuspended: body.premiumLiveSuspended } : {}),
        ...(body.extendDays ? { premiumLiveExpiresAt: nextExpiry } : {}),
        ...(body.premiumVoiceCapacityOverride !== undefined ? { premiumVoiceCapacityOverride: body.premiumVoiceCapacityOverride } : {}),
        updatedAt: new Date(),
      })
      .where(eq(traderProfiles.id, trader.id))
      .returning();

    const settings = await getSettings();
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'TRADER_PREMIUM_LIVE_UPDATED',
      entityType: 'trader_profiles',
      entityId: trader.id,
      previousValue: {
        premiumLiveEnabled: trader.premiumLiveEnabled,
        premiumLiveSuspended: trader.premiumLiveSuspended,
        premiumLiveExpiresAt: trader.premiumLiveExpiresAt,
        premiumVoiceCapacityOverride: trader.premiumVoiceCapacityOverride,
      },
      newValue: body as Record<string, unknown>,
    });

    res.json({ ok: true, trader: updated, entitlement: computeTraderVoiceEntitlement(updated, settings) });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update trader Premium Live status.');
  }
});

// Head Admin: directly grant live streaming access (Standard or Premium, days + optional custom hours/day) to a selected trader
app.post('/api/admin/traders/:traderId/grant-streaming', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      tier: z.enum(['STANDARD', 'PREMIUM']).default('STANDARD'),
      days: z.number().int().min(1).max(365).default(1),
      streamingHoursOverride: z.number().int().min(1).max(24).nullable().optional(),
      note: z.string().max(240).optional(),
    });
    const body = schema.parse(req.body ?? {});

    const [trader] = await db
      .select()
      .from(traderProfiles)
      .where(eq(traderProfiles.id, req.params.traderId))
      .limit(1);
    if (!trader) {
      res.status(404).json({ error: 'Trader not found.' });
      return;
    }

    const now = Date.now();
    const baseSubExpiry =
      trader.subscriptionRenewsAt && new Date(trader.subscriptionRenewsAt).getTime() > now
        ? new Date(trader.subscriptionRenewsAt).getTime()
        : now;
    const nextSubExpiry = new Date(baseSubExpiry + body.days * 86_400_000);

    const basePremExpiry =
      trader.premiumLiveExpiresAt && new Date(trader.premiumLiveExpiresAt).getTime() > now
        ? new Date(trader.premiumLiveExpiresAt).getTime()
        : now;
    const nextPremExpiry = new Date(basePremExpiry + body.days * 86_400_000);

    const [updated] = await db
      .update(traderProfiles)
      .set({
        subscriptionStatus: 'ACTIVE',
        subscriptionRenewsAt: nextSubExpiry,
        ...(body.tier === 'PREMIUM'
          ? {
              premiumLiveEnabled: true,
              premiumLiveSuspended: false,
              premiumLiveExpiresAt: nextPremExpiry,
            }
          : {}),
        ...(body.streamingHoursOverride !== undefined
          ? { customStreamingHoursOverride: body.streamingHoursOverride }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(traderProfiles.id, trader.id))
      .returning();

    const settings = await getSettings();
    const entitlement = computeTraderVoiceEntitlement(updated, settings);

    await db.insert(notifications).values({
      userId: trader.userId,
      title: `${body.tier === 'PREMIUM' ? 'Premium' : 'Live'} Streaming Access Granted`,
      message: `Head Admin granted you ${body.tier === 'PREMIUM' ? 'Premium' : 'Standard'} live streaming access for ${body.days} ${body.days === 1 ? 'day' : 'days'} (${entitlement.effectiveDailyStreamingHours} hrs/day).${body.note ? ` Note: ${body.note}` : ''}`,
      channel: 'IN_APP',
      linkPath: '/trader',
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'TRADER_STREAMING_ACCESS_GRANTED',
      entityType: 'trader_profiles',
      entityId: trader.id,
      previousValue: {
        subscriptionStatus: trader.subscriptionStatus,
        subscriptionRenewsAt: trader.subscriptionRenewsAt,
        premiumLiveEnabled: trader.premiumLiveEnabled,
        premiumLiveExpiresAt: trader.premiumLiveExpiresAt,
        customStreamingHoursOverride: trader.customStreamingHoursOverride,
      },
      newValue: {
        tier: body.tier,
        days: body.days,
        streamingHoursOverride: body.streamingHoursOverride ?? null,
        effectiveDailyStreamingHours: entitlement.effectiveDailyStreamingHours,
        note: body.note ?? '',
      },
    });

    res.json({ ok: true, trader: updated, entitlement });
  } catch (err) {
    handleRouteError(res, err, 'Failed to grant streaming access to trader.');
  }
});

app.post('/api/live/sessions/:id/moderate', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const subSettings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const subState = computeTraderSubscriptionState(freshTrader || { ...trader, subscriptionRenewsAt: null }, subSettings);
    if (subState.isRestricted) {
      res.status(403).json({
        code: 'TRADER_SUBSCRIPTION_REQUIRED',
        subscriptionState: subState,
        error: subState.bannerMessage || `Activate a daily pay-as-you-go pass (${subSettings.currencySymbol} ${subState.dailyRate}/day) before responding to customers in live rooms.`,
      });
      return;
    }
    const sessionRaw = await loadLiveSessionByIdSafe(req.params.id);
    const sessionRow = sessionRaw && sessionRaw.traderId === trader.id ? sessionRaw : null;
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found or not owned by your shop.' });
      return;
    }

    const schema = z.object({
      targetUserId: z.string().uuid(),
      action: z.enum(['APPROVE_SPEAK', 'APPROVE_VIDEO', 'MUTE', 'REMOVE', 'BLOCK']),
    });
    const body = schema.parse(req.body);
    const update: Partial<typeof liveParticipants.$inferInsert> = {};
    if (body.action === 'APPROVE_SPEAK') {
      update.canSpeak = true;
      update.isMuted = false;
      update.speakRequested = false;
      update.role = 'SPEAKER';
    } else if (body.action === 'APPROVE_VIDEO') {
      update.canVideo = true;
      update.canSpeak = true;
      update.isMuted = false;
      update.videoRequested = false;
      update.role = 'SPEAKER';
    } else if (body.action === 'MUTE') {
      update.isMuted = true;
      update.canSpeak = false;
    } else if (body.action === 'REMOVE') {
      update.canSpeak = false;
      update.canVideo = false;
      update.isMuted = true;
      update.role = 'VIEWER';
      update.leftAt = new Date();
    } else if (body.action === 'BLOCK') {
      update.isBlocked = true;
      update.canSpeak = false;
      update.canVideo = false;
      update.leftAt = new Date();
    }
    await db
      .update(liveParticipants)
      .set(update)
      .where(and(eq(liveParticipants.sessionId, req.params.id), eq(liveParticipants.userId, body.targetUserId)));

    await syncLiveKitModeration({
      roomName: sessionRow.roomName,
      targetIdentity: body.targetUserId,
      action: body.action,
    });

    broadcastToRoom(req.params.id, 'participant:updated', { userId: body.targetUserId, ...update });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Moderation action failed.');
  }
});

// ── Live Room Safety Reporting (Apple App Store & Google Play UGC requirement) ─
app.post('/api/live/sessions/:id/report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      reason: z.enum(['OFF_APP_CONTACT', 'SPAM', 'HARASSMENT', 'SCAM_FRAUD', 'COUNTERFEIT', 'INAPPROPRIATE', 'OTHER']),
      details: z.string().trim().max(500).optional(),
      messageId: z.string().uuid().optional(),
      reportedUserId: z.string().uuid().optional(),
      reportedDisplayName: z.string().trim().max(120).optional(),
      messageSnippet: z.string().trim().max(240).optional(),
    });
    const body = schema.parse(req.body ?? {});

    const sessionRow = await loadLiveSessionByIdSafe(req.params.id);
    if (!sessionRow) {
      res.status(404).json({ error: 'Live session not found.' });
      return;
    }

    const reportRef = await generateRef('RPT');
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: req.actor!.role,
      action: 'LIVE_CONTENT_REPORTED',
      entityType: 'live_sessions',
      entityId: sessionRow.id,
      newValue: {
        reportRef,
        sessionTitle: sessionRow.title,
        reason: body.reason,
        messageId: body.messageId ?? null,
        reportedUserId: body.reportedUserId ?? null,
        reportedDisplayName: body.reportedDisplayName ?? null,
        messageSnippet: body.messageSnippet ?? null,
        reporterName: req.actor!.fullName,
      },
      reason: body.details?.trim() || body.reason,
    });

    const headAdmins = await db
      .select({ userId: adminAccounts.userId })
      .from(adminAccounts)
      .where(and(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'), eq(adminAccounts.active, true)));

    if (headAdmins.length > 0) {
      await db.insert(notifications).values(
        headAdmins.map((ha) => ({
          userId: ha.userId,
          title: `Live Room Report (${reportRef})`,
          message: `${req.actor!.fullName} reported ${body.reportedDisplayName || 'content'} in "${sessionRow.title}" for ${body.reason.replace(/_/g, ' ')}.`,
          linkPath: '/admin',
        })),
      );
    }

    res.status(201).json({
      ok: true,
      reportRef,
      message: 'Report submitted to Dwadie Head Admin for safety review.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Could not submit report.');
  }
});

// ── Purchase Requests & Customer Approval Flow ───────────────────────────────
app.post('/api/purchase-requests', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    if (trader.verificationStatus !== 'APPROVED') {
      res.status(403).json({ error: 'Only approved traders can submit purchase requests.' });
      return;
    }
    const subSettings = await getSettings();
    const freshTrader = await loadTraderByIdSafe(trader.id);
    const subState = computeTraderSubscriptionState(freshTrader || { ...trader, subscriptionRenewsAt: null }, subSettings);
    if (subState.isRestricted) {
      res.status(403).json({
        code: 'TRADER_SUBSCRIPTION_REQUIRED',
        subscriptionState: subState,
        error: subState.bannerMessage || `Activate a daily pay-as-you-go pass (${subSettings.currencySymbol} ${subState.dailyRate}/day) before responding to customers or sending purchase requests.`,
      });
      return;
    }
    const schema = z.object({
      customerMarketId: z.string().min(4),
      productId: z.string().uuid(),
      quantity: z.number().int().positive(),
      agreedUnitPrice: z.number().positive(),
      discountAmount: z.number().min(0).default(0),
      sessionId: z.string().uuid().optional(),
      notes: z.string().max(400).optional(),
    });
    const body = schema.parse(req.body);

    const [customer] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.marketId, body.customerMarketId.trim().toUpperCase()))
      .limit(1);
    if (!customer) {
      res.status(404).json({ error: `Customer Market ID "${body.customerMarketId}" not found.` });
      return;
    }

    const [product] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, body.productId), eq(products.traderId, trader.id)))
      .limit(1);
    if (!product) {
      res.status(404).json({ error: 'Product not found in your storefront.' });
      return;
    }

    if (product.stockQty - product.reservedQty < body.quantity) {
      res.status(400).json({ error: `Insufficient available stock (${product.stockQty - product.reservedQty} remaining).` });
      return;
    }

    const settings = await getSettings();
    const requestRef = await generateRef('REQ');
    const expiresAt = new Date(Date.now() + settings.purchaseRequestExpiryMinutes * 60 * 1000);
    const declaredWeightKg = (Number(product.weightKg) * body.quantity).toFixed(2);

    const [created] = await db
      .insert(purchaseRequests)
      .values({
        requestRef,
        sessionId: body.sessionId ?? null,
        traderId: trader.id,
        customerId: customer.id,
        customerMarketId: customer.marketId,
        traderMarketId: trader.marketId,
        productId: product.id,
        productName: product.name,
        quantity: body.quantity,
        unit: product.unit,
        declaredWeightKg,
        agreedUnitPrice: body.agreedUnitPrice.toFixed(2),
        discountAmount: body.discountAmount.toFixed(2),
        notes: body.notes?.trim() ?? '',
        status: 'AWAITING_CUSTOMER_APPROVAL',
        idempotencyKey: `pr-${crypto.randomUUID()}`,
        expiresAt,
      })
      .returning();

    await db.insert(notifications).values({
      userId: customer.userId,
      title: 'New Purchase Request',
      message: `${trader.businessName} sent purchase request ${requestRef} for ${body.quantity} ${product.unit}(s) of ${product.name}.`,
      linkPath: '/orders',
    });

    if (body.sessionId) {
      sendToUserInRoom(body.sessionId, customer.userId, 'purchase_request:created', created);
    }

    res.status(201).json({ purchaseRequest: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to send purchase request.');
  }
});

// Customer Accept / Reject Purchase Request (No payment collected on reject!)
app.post('/api/purchase-requests/:id/respond', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      action: z.enum(['ACCEPT', 'REJECT', 'CLARIFY']),
      deliveryMethod: z.enum(['DELIVERY_POINT', 'HOME_DELIVERY']).default('DELIVERY_POINT'),
      serviceLevel: z.enum(['STANDARD', 'PREMIUM']).default('STANDARD'),
      channels: PAYSTACK_CHANNELS_SCHEMA,
      idempotencyKey: z.string().min(6).max(100).optional(),
    });
    const body = schema.parse(req.body);
    const customer = req.actor!.customerProfile!;

    const [pr] = await db
      .select()
      .from(purchaseRequests)
      .where(and(eq(purchaseRequests.id, req.params.id), eq(purchaseRequests.customerId, customer.id)))
      .limit(1);

    if (!pr) {
      res.status(404).json({ error: 'Purchase request not found.' });
      return;
    }
    if (pr.status !== 'AWAITING_CUSTOMER_APPROVAL') {
      res.status(409).json({ error: `Request is already ${pr.status}.` });
      return;
    }

    if (body.action === 'REJECT') {
      await db.update(purchaseRequests).set({ status: 'REJECTED', updatedAt: new Date() }).where(eq(purchaseRequests.id, pr.id));
      res.json({ status: 'REJECTED', message: 'Purchase request rejected. No payment was collected.' });
      return;
    }

    if (body.action === 'CLARIFY') {
      await db.update(purchaseRequests).set({ status: 'CLARIFICATION_REQUESTED', updatedAt: new Date() }).where(eq(purchaseRequests.id, pr.id));
      res.json({ status: 'CLARIFICATION_REQUESTED', message: 'Clarification request sent to trader.' });
      return;
    }

    // ACCEPT → Require activated customer account only when Head Admin has Activation Fee turned ON
    if (!customer.isActivated) {
      const settings = await getSettings();
      if (settings.customerActivationFeeEnabled) {
        res.status(403).json({
          code: 'ACTIVATION_REQUIRED',
          activationFee: settings.customerActivationFee,
          error: `Account activation (${settings.currencySymbol} ${Number(settings.customerActivationFee).toFixed(2)} one-time) is required before confirming an order.`,
        });
        return;
      }
    }

    // ACCEPT → Snapshot customer location, reserve inventory, auto-assign collection centre, create order & payment attempt
    if (!customer.areaId || !customer.countryId) {
      res.status(400).json({ error: 'Please set your registered location in Account → My Location before accepting.' });
      return;
    }
    const loc = await resolveLocationSnapshotNames(customer.areaId);
    if (!loc) {
      res.status(400).json({ error: 'Registered location is no longer active.' });
      return;
    }
    const settings = await getSettings();
    const trader = await loadTraderByIdSafe(pr.traderId);
    const dp = customer.defaultDeliveryPointId
      ? (await db.select().from(deliveryPoints).where(eq(deliveryPoints.id, customer.defaultDeliveryPointId)).limit(1))[0] ?? null
      : await assignBestDeliveryPoint(customer.areaId);

    const assignedCol = trader
      ? await assignBestCollectionCentre(trader.areaId, trader.cityId)
      : null;

    const specialDeliveryRequired = !dp;
    const effectiveDeliveryMethod = specialDeliveryRequired ? 'HOME_DELIVERY' : body.deliveryMethod;
    const specialDeliveryNote = specialDeliveryRequired
      ? 'Your selected area does not yet have a registered delivery point. This order will kindly use Special Delivery while our office works to open a Delivery Point in your area soon. You can update your location anytime.'
      : null;

    const feeCalc = await calculateDeliveryFee({
      countryId: loc.country.id,
      cityId: loc.city.id,
      areaId: loc.area.id,
      deliveryMethod: effectiveDeliveryMethod,
      serviceLevel: body.serviceLevel,
      weightKg: Number(pr.declaredWeightKg),
    });

    const subtotal = Math.max(0, Number(pr.agreedUnitPrice) * pr.quantity - Number(pr.discountAmount));
    const khayaAssistanceFee = Number(settings.khayaAssistanceFee ?? 3);
    const productsHandlingFee = Number(settings.productsHandlingFee ?? 2);
    const serviceFeeTotal = Number((khayaAssistanceFee + productsHandlingFee).toFixed(2));
    const activationFee = customer.isActivated || !settings.customerActivationFeeEnabled ? 0 : Number(settings.customerActivationFee);
    const totalPayable = Number((subtotal + feeCalc.totalFee + serviceFeeTotal + activationFee).toFixed(2));
    // Trader encounter fee (set by Head Admin, default GH₵ 2.00) is ONLY charged after successful product payment.
    const quotedEncounterFee = Number(settings.traderOrderFee);

    const orderRef = await generateRef('ORD');
    const subOrderRef = `${orderRef}-A`;
    const pickupPin = String(crypto.randomInt(1000, 9999));
    const pinHash = await hashPin(pickupPin);

    // Reserve inventory atomically
    await db
      .update(products)
      .set({ reservedQty: sql`${products.reservedQty} + ${pr.quantity}` })
      .where(eq(products.id, pr.productId));

    await db
      .update(purchaseRequests)
      .set({ status: 'ACCEPTED', updatedAt: new Date() })
      .where(eq(purchaseRequests.id, pr.id));

    const [parentOrder] = await db
      .insert(parentOrders)
      .values({
        orderRef,
        customerId: customer.id,
        customerMarketId: customer.marketId,
        deliveryMethod: effectiveDeliveryMethod,
        serviceLevel: body.serviceLevel,
        snapshotCountryName: loc.country.name,
        snapshotRegionName: loc.region.name,
        snapshotCityName: loc.city.name,
        snapshotAreaName: loc.area.name,
        snapshotStreetAddress: customer.streetAddress ?? '',
        snapshotGhanaPostGps: customer.ghanaPostGps ?? '',
        snapshotGpsLat: customer.gpsLat ?? null,
        snapshotGpsLng: customer.gpsLng ?? null,
        snapshotDeliveryPointId: dp?.id ?? null,
        snapshotDeliveryCode: dp?.deliveryCode ?? null,
        snapshotDeliveryPointName: dp?.name ?? null,
        snapshotDeliveryPointAddress: dp?.streetAddress ?? null,
        pickupPinHash: pinHash,
        pickupPinPreview: pickupPin,
        subtotalAmount: subtotal.toFixed(2),
        deliveryFeeAmount: feeCalc.totalFee.toFixed(2),
        khayaAssistanceFee: khayaAssistanceFee.toFixed(2),
        productsHandlingFee: productsHandlingFee.toFixed(2),
        serviceFeeTotal: serviceFeeTotal.toFixed(2),
        activationFeeAmount: activationFee.toFixed(2),
        totalPayableAmount: totalPayable.toFixed(2),
        pricingRuleSnapshot: {
          ...feeCalc,
          khayaAssistanceFee,
          productsHandlingFee,
          serviceFeeTotal,
          specialDeliveryRequired,
        },
        specialDeliveryRequired,
        specialDeliveryNote,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'UNPAID',
      })
      .returning();

    const [subOrder] = await db
      .insert(traderSubOrders)
      .values({
        subOrderRef,
        parentOrderId: parentOrder.id,
        traderId: pr.traderId,
        traderMarketId: pr.traderMarketId,
        customerMarketId: customer.marketId,
        purchaseRequestId: pr.id,
        assignedCollectionCentreId: assignedCol?.id ?? null,
        snapshotCollectionCode: assignedCol?.collectionCode ?? null,
        snapshotCollectionName: assignedCol?.name ?? null,
        snapshotCollectionAddress: assignedCol?.streetAddress ?? null,
        needsAdminIntervention: !assignedCol,
        grossAmount: subtotal.toFixed(2),
        platformOrderFee: '0.00',
        netTraderEarnings: subtotal.toFixed(2),
        earningsStatus: 'SALE_RECORDED',
        status: 'AWAITING_PAYMENT',
      })
      .returning();

    await db.insert(orderItems).values({
      subOrderId: subOrder.id,
      productId: pr.productId,
      productName: pr.productName,
      unit: pr.unit,
      quantity: pr.quantity,
      declaredWeightKg: pr.declaredWeightKg,
      unitPrice: pr.agreedUnitPrice,
      lineTotal: subtotal.toFixed(2),
    });

    await db.insert(orderStatusEvents).values({
      parentOrderId: parentOrder.id,
      subOrderId: subOrder.id,
      customerMarketId: customer.marketId,
      traderMarketId: pr.traderMarketId,
      actingUserId: req.actor!.userId,
      actingRole: 'CUSTOMER',
      previousStatus: 'AWAITING_CUSTOMER_APPROVAL',
      newStatus: 'INVENTORY_RESERVED',
      facilityCode: dp?.deliveryCode ?? null,
      notes: assignedCol
        ? `Assigned collection centre: ${assignedCol.collectionCode}. Delivery fee: ${settings.currencySymbol}${feeCalc.totalFee.toFixed(2)}. Trader encounter fee (${settings.currencySymbol}${quotedEncounterFee.toFixed(2)}) applies only after successful product payment.`
        : `No active collection centre matched — flagged for Head Admin review. Trader encounter fee (${settings.currencySymbol}${quotedEncounterFee.toFixed(2)}) applies only after successful product payment.`,
    });

    // Initiate real Paystack MoMo & Card checkout (honest status when keys are unconfigured)
    const paymentRef = await generateRef('PAY');
    const idempotencyKey = body.idempotencyKey || `pay-${parentOrder.id}`;
    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: req.actor!.email,
      amount: totalPayable,
      currency: settings.currencyCode,
      purpose: 'ORDER_PAYMENT',
      channels: normalizeChannels(body.channels),
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        orderRef: parentOrder.orderRef,
        parentOrderId: parentOrder.id,
        customerMarketId: customer.marketId,
      },
    });

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        parentOrderId: parentOrder.id,
        userId: req.actor!.userId,
        purpose: 'ORDER_PAYMENT',
        provider: initResult.provider,
        amount: totalPayable.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: initResult.note,
      })
      .returning();

    await db
      .update(parentOrders)
      .set({ paymentStatus: initResult.status })
      .where(eq(parentOrders.id, parentOrder.id));

    await db.insert(ledgerEntries).values({
      entryRef: await generateRef('LDG'),
      category: 'TRADER_SALE',
      direction: 'CREDIT',
      amount: subtotal.toFixed(2),
      currencyCode: settings.currencyCode,
      parentOrderId: parentOrder.id,
      subOrderId: subOrder.id,
      traderId: pr.traderId,
      customerId: customer.id,
      description: `Sale recorded for ${subOrderRef} (awaiting verified payment & inspection).`,
    });

    res.status(201).json({
      parentOrder,
      subOrder,
      payment,
      paymentInit: initResult,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to accept purchase request.');
  }
});

// Paystack Webhook Verification (HMAC-SHA512 using PAYSTACK_WEBHOOK_SECRET or PAYSTACK_SECRET_KEY)
app.post('/api/webhooks/paystack', async (req: express.Request & { rawBody?: string }, res) => {
  try {
    const signature = req.headers['x-paystack-signature'] as string | undefined;
    if (!verifyPaystackWebhookSignature(req.rawBody || '', signature)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const event = req.body as {
      event?: string;
      data?: {
        id?: number;
        reference?: string;
        amount?: number;
        currency?: string;
        channel?: string;
        gateway_response?: string;
      };
    };

    if (event.event === 'charge.success' && event.data?.reference) {
      await confirmVerifiedPayment({
        reference: event.data.reference,
        amountSubunits: typeof event.data.amount === 'number' ? event.data.amount : undefined,
        currency: event.data.currency,
        providerTransactionId: event.data.id != null ? String(event.data.id) : null,
        channel: event.data.channel || null,
        gatewayResponse: event.data.gateway_response || null,
        actingRole: 'PAYSTACK_WEBHOOK',
      });
    } else if (event.event === 'charge.failed' && event.data?.reference) {
      await db
        .update(payments)
        .set({
          status: 'FAILED',
          providerTransactionId: event.data.id != null ? String(event.data.id) : null,
          rawStatusNote: event.data.gateway_response || 'Payment failed on Paystack.',
          updatedAt: new Date(),
        })
        .where(and(eq(payments.paymentRef, event.data.reference), eq(payments.status, 'PENDING')));
    }

    res.json({ received: true });
  } catch (err) {
    handleRouteError(res, err, 'Webhook processing failed.');
  }
});

// ── Trader Portal Endpoints ──────────────────────────────────────────────────
app.get('/api/trader/dashboard', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const profile = await loadTraderByIdSafe(trader.id);
    if (!profile) {
      res.status(404).json({ error: 'Trader profile not found.' });
      return;
    }
    const settings = await getSettings();
    const [myProducts, mySubOrders, mySessions, myRequests, myRefs, subPayments, allCats] = await Promise.all([
      db.select().from(products).where(eq(products.traderId, trader.id)).orderBy(desc(products.createdAt)),
      db.select().from(traderSubOrders).where(eq(traderSubOrders.traderId, trader.id)).orderBy(desc(traderSubOrders.createdAt)),
      loadAllLiveSessionsByTraderSafe(trader.id),
      db.select().from(purchaseRequests).where(eq(purchaseRequests.traderId, trader.id)).orderBy(desc(purchaseRequests.createdAt)),
      db.select().from(referralRewards).where(eq(referralRewards.referrerUserId, req.actor!.userId)),
      db
        .select()
        .from(payments)
        .where(and(eq(payments.userId, req.actor!.userId), eq(payments.purpose, 'TRADER_SUBSCRIPTION')))
        .orderBy(desc(payments.createdAt))
        .limit(20),
      db.select({ id: categories.id, name: categories.name }).from(categories),
    ]);
    const categoryNameById = new Map(allCats.map((c) => [c.id, c.name]));

    const dailyHours = getEffectiveTraderStreamingHours(profile, settings);
    const streamingUsage = await getTraderStreamingUsageToday(profile.id, dailyHours);
    const subscriptionState = computeTraderSubscriptionState(profile, settings, new Date(), streamingUsage);
    await maybeSendMonthlyTraderReminder(profile, settings, subscriptionState);

    // Waiting customers online in this trader's live sessions (visible even when restricted so trader sees who is waiting!)
    const mySessionIds = mySessions.filter((s) => s.status === 'LIVE').map((s) => s.id);
    const waitingCustomers = mySessionIds.length
      ? await db
          .select({
            id: liveParticipants.id,
            sessionId: liveParticipants.sessionId,
            displayName: liveParticipants.displayName,
            marketId: liveParticipants.marketId,
            handRaised: liveParticipants.handRaised,
            speakRequested: liveParticipants.speakRequested,
            videoRequested: liveParticipants.videoRequested,
            bargainRequested: liveParticipants.bargainRequested,
            joinedAt: liveParticipants.joinedAt,
          })
          .from(liveParticipants)
          .where(inArray(liveParticipants.sessionId, mySessionIds))
          .orderBy(desc(liveParticipants.joinedAt))
          .limit(50)
      : [];

    const activeCollectionCentres = await db
      .select({
        id: collectionCentres.id,
        collectionCode: collectionCentres.collectionCode,
        name: collectionCentres.name,
        streetAddress: collectionCentres.streetAddress,
        operatingHours: collectionCentres.operatingHours,
      })
      .from(collectionCentres)
      .where(eq(collectionCentres.active, true))
      .orderBy(collectionCentres.name);

    const proration = calculateProratedSubscription(
      getEffectiveDailyRate(settings),
      profile.trialEndsAt ?? new Date(),
    );

    const earningsSummary = {
      totalSales: mySubOrders.reduce((acc, s) => acc + Number(s.grossAmount), 0),
      pendingVerification: mySubOrders
        .filter((s) => ['SALE_RECORDED', 'AWAITING_TRADER_DELIVERY', 'AWAITING_INSPECTION', 'DISCREPANCY_UNDER_REVIEW'].includes(s.earningsStatus))
        .reduce((acc, s) => acc + Number(s.netTraderEarnings), 0),
      verifiedEarnings: mySubOrders
        .filter((s) => s.earningsStatus === 'VERIFIED_EARNINGS' || s.earningsStatus === 'INSPECTION_PASSED')
        .reduce((acc, s) => acc + Number(s.netTraderEarnings), 0),
      paidAmount: mySubOrders
        .filter((s) => s.earningsStatus === 'PAID')
        .reduce((acc, s) => acc + Number(s.netTraderEarnings), 0),
      platformFees: mySubOrders.reduce((acc, s) => acc + Number(s.platformOrderFee), 0),
    };

    const subOrderParentIds = [...new Set(mySubOrders.map((s) => s.parentOrderId))];
    const subOrderParents = subOrderParentIds.length
      ? await db
          .select({ id: parentOrders.id, orderRef: parentOrders.orderRef, paymentStatus: parentOrders.paymentStatus })
          .from(parentOrders)
          .where(inArray(parentOrders.id, subOrderParentIds))
      : [];
    const subParentMap = new Map(subOrderParents.map((p) => [p.id, p]));
    const enrichedSubOrders = await Promise.all(
      mySubOrders.map(async (s) => {
        const items = await db.select().from(orderItems).where(eq(orderItems.subOrderId, s.id));
        const parent = subParentMap.get(s.parentOrderId);
        return {
          ...s,
          parentOrderRef: parent?.orderRef ?? '',
          parentPaymentStatus: parent?.paymentStatus ?? 'UNPAID',
          items,
        };
      }),
    );

    res.json({
      profile: { ...profile, subscriptionState },
      subscriptionState,
      streamingUsage,
      subscriptionPayments: subPayments,
      waitingCustomers,
      collectionCentres: activeCollectionCentres,
      products: myProducts.map((p) => ({
        ...p,
        categoryName: p.categoryId ? (categoryNameById.get(p.categoryId) ?? null) : null,
      })),
      subOrders: enrichedSubOrders,
      sessions: mySessions,
      purchaseRequests: myRequests,
      referrals: myRefs,
      earningsSummary,
      proration,
      settings,
      videoProvider: getLiveVideoProviderStatus(),
      paymentProvider: getPaystackStatus(),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load trader dashboard.');
  }
});

// Trader Daily Pay-As-You-Go / Weekly Subscription via Paystack Mobile Money / Card
app.post('/api/trader/subscription/pay-paystack', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const schema = z
      .object({
        channels: PAYSTACK_CHANNELS_SCHEMA,
        days: z.number().int().min(1).max(84).optional(),
        weeks: z.number().int().min(1).max(12).optional(),
      })
      .optional();
    const body = schema.parse(req.body ?? {});
    const channels = normalizeChannels(body?.channels);

    const trader = req.actor!.traderProfile!;
    const settings = await getSettings();
    const billingMode = getEffectiveBillingMode(settings);
    const isWeekly = billingMode === 'WEEKLY';
    const dailyRate = getEffectiveDailyRate(settings);
    const weeklyRate = getEffectiveWeeklyRate(settings);
    const dailyHours = getEffectiveDailyStreamingHours(settings);
    const weeks = isWeekly
      ? body?.weeks ?? (body?.days ? Math.max(1, Math.min(12, Math.round(body.days / 7))) : 1)
      : 0;
    const days = isWeekly ? weeks * 7 : Math.min(30, body?.days ?? 1);
    const feeAmount = isWeekly
      ? Math.round(weeklyRate * weeks * 100) / 100
      : Math.round(dailyRate * days * 100) / 100;
    const paymentRef = await generateRef('TSB');
    const idempotencyKey = `tsb-${trader.id}-${Date.now()}`;

    const initResult = await initiatePaymentWithProvider({
      paymentRef,
      email: req.actor!.email,
      amount: feeAmount,
      currency: settings.currencyCode,
      purpose: 'TRADER_SUBSCRIPTION',
      channels,
      callbackUrl: getPaystackCallbackUrl(req),
      metadata: {
        traderId: trader.id,
        traderMarketId: trader.marketId,
        businessName: trader.businessName,
        billingMode,
        ...(isWeekly ? { weeks, weeklyRate: weeklyRate.toFixed(2) } : {}),
        days,
        dailyRate: dailyRate.toFixed(2),
        dailyStreamingHours: dailyHours,
      },
    });

    const notePrefix = isWeekly
      ? `${weeks} week(s) (${days} days) weekly subscription @ ${settings.currencySymbol}${weeklyRate.toFixed(2)}/week (${dailyHours}h/day live limit).`
      : `${days} day(s) daily pay-as-you-go pass @ ${settings.currencySymbol}${dailyRate.toFixed(2)}/day (${dailyHours}h/day live limit).`;

    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey,
        userId: req.actor!.userId,
        purpose: 'TRADER_SUBSCRIPTION',
        provider: initResult.provider,
        amount: feeAmount.toFixed(2),
        currencyCode: settings.currencyCode,
        status: initResult.status,
        rawStatusNote: `${notePrefix} ${initResult.note || ''}`.trim(),
      })
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: isWeekly ? 'TRADER_WEEKLY_SUB_PAYSTACK_INITIATED' : 'TRADER_DAILY_PASS_PAYSTACK_INITIATED',
      entityType: 'payments',
      entityId: paymentRef,
      newValue: {
        traderMarketId: trader.marketId,
        billingMode,
        ...(isWeekly ? { weeks, weeklyRate: weeklyRate.toFixed(2) } : {}),
        days,
        dailyRate: dailyRate.toFixed(2),
        dailyStreamingHours: dailyHours,
        amount: feeAmount.toFixed(2),
        channels,
        mode: initResult.mode,
      },
    });

    res.status(201).json({
      payment,
      paymentInit: initResult,
      billingMode,
      dailyRate: dailyRate.toFixed(2),
      weeklyRate: weeklyRate.toFixed(2),
      dailyStreamingHours: dailyHours,
      weeks: isWeekly ? weeks : undefined,
      days,
      monthlyFee: feeAmount.toFixed(2),
      currencySymbol: settings.currencySymbol,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to initiate daily pass payment.');
  }
});

app.post('/api/products', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    if (trader.verificationStatus !== 'APPROVED') {
      res.status(403).json({ error: 'Account pending approval. Products cannot be published yet.' });
      return;
    }
    const schema = z.object({
      name: z.string().min(2).max(120),
      categoryId: z.string().uuid().optional(),
      subcategory: z.string().max(80).optional(),
      description: z.string().max(1000).optional(),
      brand: z.string().max(80).optional(),
      listingType: z.enum(['RETAIL', 'WHOLESALE', 'BOTH']).default('RETAIL'),
      price: z.number().positive().optional(),
      basePrice: z.number().positive().optional(),
      passEncounterFee: z.boolean().default(true),
      unit: z.string().min(1).max(30),
      weightKg: z.number().positive().default(1),
      packageSize: z.string().max(60).optional(),
      condition: z.string().max(60).optional(),
      stockQty: z.number().int().min(0),
      images: z.array(z.string().min(1)).max(8).optional(),
    });
    const body = schema.parse(req.body);
    const settings = await getSettings();
    const encounterFee = Number(settings.traderOrderFee);
    const rawBase = body.basePrice ?? body.price;
    if (!rawBase || rawBase <= 0) {
      res.status(400).json({ error: 'Provide a valid product price.' });
      return;
    }
    let resolvedCategoryName: string | null = null;
    if (body.categoryId) {
      const [catRow] = await db
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(eq(categories.id, body.categoryId))
        .limit(1);
      if (!catRow) {
        res.status(400).json({ error: 'Selected category not found.' });
        return;
      }
      resolvedCategoryName = catRow.name;
    }
    const sanitizedImages = (body.images ?? [])
      .map((img) => {
        if (img.startsWith('data:image/')) {
          const check = validateSafeAvatarDataUrl(img);
          return check.ok ? check.value : null;
        }
        return isSafeHttpOrRelativeUrl(img);
      })
      .filter((x): x is string => Boolean(x));

    // If trader chooses to add the platform encounter fee (e.g., GH₵ 2.00) to customer price,
    // customer pays (basePrice + encounterFee) so the trader keeps 100% of their product price.
    const customerPrice = body.passEncounterFee
      ? Number((rawBase + encounterFee).toFixed(2))
      : Number(rawBase.toFixed(2));

    const [created] = await db
      .insert(products)
      .values({
        traderId: trader.id,
        categoryId: body.categoryId ?? null,
        subcategory: body.subcategory?.trim() || null,
        name: body.name.trim(),
        description: body.description?.trim() ?? '',
        brand: body.brand?.trim() ?? '',
        listingType: body.listingType,
        price: customerPrice.toFixed(2),
        unit: body.unit.trim(),
        weightKg: body.weightKg.toFixed(2),
        packageSize: body.packageSize ?? 'Standard',
        condition: body.condition ?? 'New',
        stockQty: body.stockQty,
        images: sanitizedImages.length ? sanitizedImages : ['/images/product_tomatoes.jpg'],
        available: true,
        moderationStatus: 'APPROVED',
      })
      .returning();
    invalidateMarketplaceCache();
    res.status(201).json({
      product: { ...created, categoryName: resolvedCategoryName },
      pricingBreakdown: {
        traderBasePrice: rawBase.toFixed(2),
        encounterFee: encounterFee.toFixed(2),
        passEncounterFee: body.passEncounterFee,
        customerPrice: customerPrice.toFixed(2),
        traderNetAfterPaidOrder: (body.passEncounterFee ? rawBase : Math.max(0, rawBase - encounterFee)).toFixed(2),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create product.');
  }
});

app.patch('/api/products/:id', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      description: z.string().max(1000).optional(),
      brand: z.string().max(80).optional(),
      listingType: z.enum(['RETAIL', 'WHOLESALE', 'BOTH']).optional(),
      categoryId: z.string().uuid().optional(),
      subcategory: z.string().max(80).optional(),
      basePrice: z.number().positive().optional(),
      passEncounterFee: z.boolean().optional(),
      stockQty: z.number().int().min(0).optional(),
      available: z.boolean().optional(),
      images: z.array(z.string().min(1)).max(8).optional(),
    });
    const body = schema.parse(req.body);
    const settings = await getSettings();
    const encounterFee = Number(settings.traderOrderFee);
    const updateData: Partial<typeof products.$inferInsert> = { updatedAt: new Date() };
    if (body.name !== undefined) updateData.name = body.name.trim();
    if (body.description !== undefined) updateData.description = body.description.trim();
    if (body.brand !== undefined) updateData.brand = body.brand.trim();
    if (body.listingType !== undefined) updateData.listingType = body.listingType;
    if (body.categoryId !== undefined) {
      const [catRow] = await db
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(eq(categories.id, body.categoryId))
        .limit(1);
      if (!catRow) {
        res.status(400).json({ error: 'Selected category not found.' });
        return;
      }
      updateData.categoryId = body.categoryId;
    }
    if (body.subcategory !== undefined) updateData.subcategory = body.subcategory.trim() || null;
    if (body.stockQty !== undefined) updateData.stockQty = body.stockQty;
    if (body.available !== undefined) updateData.available = body.available;
    if (body.images !== undefined) {
      updateData.images = body.images
        .map((img) => {
          if (img.startsWith('data:image/')) {
            const check = validateSafeAvatarDataUrl(img);
            return check.ok ? check.value : null;
          }
          return isSafeHttpOrRelativeUrl(img);
        })
        .filter((x): x is string => Boolean(x));
    }
    if (body.basePrice !== undefined) {
      const finalPrice = body.passEncounterFee
        ? Number((body.basePrice + encounterFee).toFixed(2))
        : Number(body.basePrice.toFixed(2));
      updateData.price = finalPrice.toFixed(2);
    }
    const [updated] = await db
      .update(products)
      .set(updateData)
      .where(and(eq(products.id, req.params.id), eq(products.traderId, trader.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    let categoryName: string | null = null;
    if (updated.categoryId) {
      const [catRow] = await db
        .select({ name: categories.name })
        .from(categories)
        .where(eq(categories.id, updated.categoryId))
        .limit(1);
      categoryName = catRow?.name ?? null;
    }
    invalidateMarketplaceCache();
    res.json({ product: { ...updated, categoryName } });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update product.');
  }
});

app.delete('/api/products/:id', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const [deleted] = await db
      .delete(products)
      .where(and(eq(products.id, req.params.id), eq(products.traderId, trader.id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Product not found or already used in orders.' });
      return;
    }
    invalidateMarketplaceCache();
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Could not delete product (it may be linked to an existing order).');
  }
});

app.post('/api/trader/sub-orders/:id/dispatch-to-collection', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const [sub] = await db
      .select()
      .from(traderSubOrders)
      .where(and(eq(traderSubOrders.id, req.params.id), eq(traderSubOrders.traderId, trader.id)))
      .limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const prev = sub.status;
    const [updated] = await db
      .update(traderSubOrders)
      .set({ status: 'AWAITING_INSPECTION', earningsStatus: 'AWAITING_INSPECTION', updatedAt: new Date() })
      .where(eq(traderSubOrders.id, sub.id))
      .returning();

    await db.insert(orderStatusEvents).values({
      parentOrderId: sub.parentOrderId,
      subOrderId: sub.id,
      customerMarketId: sub.customerMarketId,
      traderMarketId: sub.traderMarketId,
      actingUserId: req.actor!.userId,
      actingRole: 'TRADER',
      previousStatus: prev,
      newStatus: 'AWAITING_INSPECTION',
      facilityCode: sub.snapshotCollectionCode,
      notes: 'Trader dispatched goods to assigned collection centre.',
    });
    res.json({ subOrder: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update dispatch status.');
  }
});

// Trader confirms goods were taken by Khaya Assistant and/or payment from collection point was received
app.post('/api/trader/sub-orders/:id/confirm-handover', requireRoles('TRADER'), async (req: AuthRequest, res) => {
  try {
    const trader = req.actor!.traderProfile!;
    const schema = z.object({
      goodsTaken: z.boolean().default(true),
      paymentReceived: z.boolean().default(true),
      note: z.string().max(400).optional(),
    });
    const body = schema.parse(req.body ?? {});
    if (!body.goodsTaken && !body.paymentReceived) {
      res.status(400).json({ error: 'Select goods taken and/or payment received to confirm.' });
      return;
    }

    const [sub] = await db
      .select()
      .from(traderSubOrders)
      .where(and(eq(traderSubOrders.id, req.params.id), eq(traderSubOrders.traderId, trader.id)))
      .limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const now = new Date();
    const [updated] = await db
      .update(traderSubOrders)
      .set({
        traderHandoverConfirmed: body.goodsTaken ? true : sub.traderHandoverConfirmed,
        traderHandoverConfirmedAt: body.goodsTaken ? now : sub.traderHandoverConfirmedAt,
        traderPaymentConfirmed: body.paymentReceived ? true : sub.traderPaymentConfirmed,
        traderPaymentConfirmedAt: body.paymentReceived ? now : sub.traderPaymentConfirmedAt,
        traderConfirmationNote: body.note?.trim() || sub.traderConfirmationNote,
        updatedAt: now,
      })
      .where(eq(traderSubOrders.id, sub.id))
      .returning();

    const parts: string[] = [];
    if (body.goodsTaken) parts.push('goods successfully handed over');
    if (body.paymentReceived) parts.push('payment from collection point received');
    const summary = `Trader confirmed ${parts.join(' and ')}.${body.note?.trim() ? ` Note: ${body.note.trim()}` : ''}`;

    await db.insert(orderStatusEvents).values({
      parentOrderId: sub.parentOrderId,
      subOrderId: sub.id,
      customerMarketId: sub.customerMarketId,
      traderMarketId: sub.traderMarketId,
      actingUserId: req.actor!.userId,
      actingRole: 'TRADER',
      previousStatus: sub.status,
      newStatus: sub.status,
      facilityCode: sub.snapshotCollectionCode,
      notes: summary,
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'TRADER',
      action: 'TRADER_HANDOVER_PAYMENT_CONFIRMED',
      entityType: 'trader_sub_orders',
      entityId: sub.subOrderRef,
      facilityCode: sub.snapshotCollectionCode,
      newValue: {
        goodsTaken: body.goodsTaken,
        paymentReceived: body.paymentReceived,
        note: body.note?.trim() || null,
      },
    });

    if (sub.assignedCollectionCentreId) {
      const colAdmins = await db
        .select({ userId: adminAccounts.userId })
        .from(adminAccounts)
        .where(
          and(
            eq(adminAccounts.adminRole, 'COLLECTION_POINT_ADMIN'),
            eq(adminAccounts.assignedFacilityId, sub.assignedCollectionCentreId),
            eq(adminAccounts.active, true),
          ),
        );
      if (colAdmins.length > 0) {
        await db.insert(notifications).values(
          colAdmins.map((ca) => ({
            userId: ca.userId,
            title: `Trader confirmed ${sub.subOrderRef}`,
            message: summary,
            linkPath: '/ops',
          })),
        );
      }
    }

    res.json({ subOrder: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to confirm handover and payment.');
  }
});

// ── Unified Ops Portal (/ops) — Strictly Facility-Scoped ────────────────────
app.get(
  '/api/ops/overview',
  requireRoles('COLLECTION_POINT_ADMIN', 'DELIVERY_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      if (!admin.assignedFacilityId) {
        res.status(400).json({ error: 'No facility assigned to your account. Contact Main Head Admin.' });
        return;
      }

      if (admin.adminRole === 'COLLECTION_POINT_ADMIN') {
        const [facility] = await db
          .select()
          .from(collectionCentres)
          .where(eq(collectionCentres.id, admin.assignedFacilityId))
          .limit(1);
        const [incoming, inspections, settlementRows] = await Promise.all([
          db
            .select()
            .from(traderSubOrders)
            .where(eq(traderSubOrders.assignedCollectionCentreId, admin.assignedFacilityId))
            .orderBy(desc(traderSubOrders.createdAt)),
          db
            .select()
            .from(inspectionRecords)
            .where(eq(inspectionRecords.collectionCentreId, admin.assignedFacilityId))
            .orderBy(desc(inspectionRecords.createdAt))
            .limit(60),
          db
            .select()
            .from(traderSettlements)
            .orderBy(desc(traderSettlements.createdAt))
            .limit(60),
        ]);
        const traderIds = [...new Set(incoming.map((s) => s.traderId))];
        const parentIds = [...new Set(incoming.map((s) => s.parentOrderId))];
        const [traderRows, parentRows] = await Promise.all([
          traderIds.length
            ? db
                .select({
                  id: traderProfiles.id,
                  userId: traderProfiles.userId,
                  businessName: traderProfiles.businessName,
                  pickupTag: traderProfiles.pickupTag,
                  marketLocation: traderProfiles.marketLocation,
                  marketCorner: traderProfiles.marketCorner,
                })
                .from(traderProfiles)
                .where(inArray(traderProfiles.id, traderIds))
            : Promise.resolve([]),
          parentIds.length
            ? db.select({ id: parentOrders.id, orderRef: parentOrders.orderRef, paymentStatus: parentOrders.paymentStatus }).from(parentOrders).where(inArray(parentOrders.id, parentIds))
            : Promise.resolve([]),
        ]);
        const traderUserIds = [...new Set(traderRows.map((t) => t.userId))];
        const traderUserRows = traderUserIds.length
          ? await db
              .select({
                id: users.id,
                fullName: users.fullName,
                phone: users.phone,
                whatsappNumber: users.whatsappNumber,
                whatsappVerified: users.whatsappVerified,
              })
              .from(users)
              .where(inArray(users.id, traderUserIds))
          : [];
        const traderUserMap = new Map(traderUserRows.map((u) => [u.id, u]));
        const traderMap = new Map(traderRows.map((t) => [t.id, t]));
        const parentMap = new Map(parentRows.map((p) => [p.id, p]));
        const itemsBySub = await Promise.all(
          incoming.map(async (s) => {
            const subInspections = inspections.filter((i) => i.subOrderId === s.id);
            const hasAcceptedInspection = subInspections.some((i) => i.decision === 'ACCEPTED');
            const latestInspection = subInspections[0] ?? null;
            const parent = parentMap.get(s.parentOrderId);
            const tr = traderMap.get(s.traderId);
            const trUser = tr ? traderUserMap.get(tr.userId) : undefined;
            return {
              ...s,
              traderBusinessName: tr?.businessName ?? s.traderMarketId,
              traderFullName: trUser?.fullName ?? '',
              traderPhone: trUser?.phone ?? null,
              traderWhatsappNumber: trUser?.whatsappNumber ?? trUser?.phone ?? null,
              traderWhatsappVerified: Boolean(trUser?.whatsappVerified),
              traderPickupTag: tr?.pickupTag ?? null,
              traderMarketLocation: tr?.marketLocation ?? '',
              traderMarketCorner: tr?.marketCorner ?? '',
              parentOrderRef: parent?.orderRef ?? '',
              parentPaymentStatus: parent?.paymentStatus ?? 'UNPAID',
              hasAcceptedInspection,
              latestInspection,
              items: await db.select().from(orderItems).where(eq(orderItems.subOrderId, s.id)),
            };
          }),
        );
        const centreSubRefs = new Set(incoming.map((s) => s.subOrderRef));
        const centreSettlements = settlementRows
          .filter((st) => st.notes && Array.from(centreSubRefs).some((r) => st.notes!.includes(r)))
          .map((st) => ({ ...st, traderBusinessName: traderMap.get(st.traderId)?.businessName ?? '' }));

        // Cash trader subscription confirmations logged by this Collection Centre (awaiting Head Admin approval)
        const subPayRows = await db
          .select()
          .from(payments)
          .where(and(eq(payments.purpose, 'TRADER_SUBSCRIPTION'), eq(payments.provider, 'COLLECTION_POINT_CASH')))
          .orderBy(desc(payments.createdAt))
          .limit(40);
        const subUserIds = [...new Set(subPayRows.map((p) => p.userId))];
        const subTraderRows = subUserIds.length
          ? await db
              .select({
                userId: traderProfiles.userId,
                marketId: traderProfiles.marketId,
                businessName: traderProfiles.businessName,
              })
              .from(traderProfiles)
              .where(inArray(traderProfiles.userId, subUserIds))
          : [];
        const traderByUser = new Map(subTraderRows.map((t) => [t.userId, t]));
        const subscriptionConfirmations = subPayRows
          .filter((p) => !facility?.collectionCode || !p.rawStatusNote || p.rawStatusNote.includes(facility.collectionCode))
          .map((p) => {
            const t = traderByUser.get(p.userId);
            return {
              id: p.id,
              paymentRef: p.paymentRef,
              traderMarketId: t?.marketId ?? '',
              traderBusinessName: t?.businessName ?? '',
              amount: p.amount,
              status: p.status,
              note: p.rawStatusNote,
              createdAt: p.createdAt,
            };
          });

        res.json({
          facilityType: 'COLLECTION_CENTRE',
          facility,
          incomingSubOrders: itemsBySub,
          inspections,
          settlements: centreSettlements,
          subscriptionConfirmations,
        });
        return;
      }

      // DELIVERY_POINT_ADMIN
      const [facility] = await db
        .select()
        .from(deliveryPoints)
        .where(eq(deliveryPoints.id, admin.assignedFacilityId))
        .limit(1);
      const [ordersRaw, pods, creditAudits] = await Promise.all([
        db
          .select({
            id: parentOrders.id,
            orderRef: parentOrders.orderRef,
            customerId: parentOrders.customerId,
            customerMarketId: parentOrders.customerMarketId,
            deliveryMethod: parentOrders.deliveryMethod,
            serviceLevel: parentOrders.serviceLevel,
            snapshotDeliveryCode: parentOrders.snapshotDeliveryCode,
            snapshotDeliveryPointName: parentOrders.snapshotDeliveryPointName,
            snapshotAreaName: parentOrders.snapshotAreaName,
            specialDeliveryRequired: parentOrders.specialDeliveryRequired,
            specialDeliveryNote: parentOrders.specialDeliveryNote,
            deliveryOtpConfirmedAt: parentOrders.deliveryOtpConfirmedAt,
            status: parentOrders.status,
            paymentStatus: parentOrders.paymentStatus,
            totalPayableAmount: parentOrders.totalPayableAmount,
            createdAt: parentOrders.createdAt,
          })
          .from(parentOrders)
          .where(eq(parentOrders.snapshotDeliveryPointId, admin.assignedFacilityId))
          .orderBy(desc(parentOrders.createdAt)),
        db
          .select()
          .from(proofOfDelivery)
          .where(eq(proofOfDelivery.deliveryPointId, admin.assignedFacilityId))
          .orderBy(desc(proofOfDelivery.createdAt))
          .limit(40),
        facility
          ? db
              .select()
              .from(auditEvents)
              .where(
                and(
                  inArray(auditEvents.action, [
                    'DELIVERY_POINT_WALLET_DEPOSIT_SUBMITTED',
                    'DELIVERY_POINT_WALLET_CREDIT',
                  ]),
                  eq(auditEvents.facilityCode, facility.deliveryCode),
                ),
              )
              .orderBy(desc(auditEvents.createdAt))
              .limit(60)
          : Promise.resolve([]),
      ]);

      const custIds = [...new Set(ordersRaw.map((o) => o.customerId))];
      const orderIds = ordersRaw.map((o) => o.id);
      const [custRows, orderSubRows] = await Promise.all([
        custIds.length
          ? db
              .select({ id: customerProfiles.id, userId: customerProfiles.userId })
              .from(customerProfiles)
              .where(inArray(customerProfiles.id, custIds))
          : Promise.resolve([]),
        orderIds.length
          ? db
              .select({ id: traderSubOrders.id, parentOrderId: traderSubOrders.parentOrderId, subOrderRef: traderSubOrders.subOrderRef })
              .from(traderSubOrders)
              .where(inArray(traderSubOrders.parentOrderId, orderIds))
          : Promise.resolve([]),
      ]);
      const custUserIds = [...new Set(custRows.map((c) => c.userId))];
      const allSubIds = orderSubRows.map((s) => s.id);
      const [custUsers, allItems] = await Promise.all([
        custUserIds.length
          ? db
              .select({
                id: users.id,
                fullName: users.fullName,
                phone: users.phone,
                whatsappNumber: users.whatsappNumber,
                whatsappVerified: users.whatsappVerified,
              })
              .from(users)
              .where(inArray(users.id, custUserIds))
          : Promise.resolve([]),
        allSubIds.length
          ? db.select().from(orderItems).where(inArray(orderItems.subOrderId, allSubIds))
          : Promise.resolve([]),
      ]);
      const custMap = new Map(custRows.map((c) => [c.id, c]));
      const custUserMap = new Map(custUsers.map((u) => [u.id, u]));
      const itemsByParent = new Map<string, typeof allItems>();
      for (const s of orderSubRows) {
        const subItems = allItems.filter((it) => it.subOrderId === s.id);
        const existing = itemsByParent.get(s.parentOrderId) ?? [];
        itemsByParent.set(s.parentOrderId, [...existing, ...subItems]);
      }

      const orders = ordersRaw.map((o) => {
        const cp = custMap.get(o.customerId);
        const cu = cp ? custUserMap.get(cp.userId) : undefined;
        const items = itemsByParent.get(o.id) ?? [];
        return {
          ...o,
          customerFullName: cu?.fullName ?? '',
          customerPhone: cu?.phone ?? null,
          customerWhatsappNumber: cu?.whatsappNumber ?? cu?.phone ?? null,
          customerWhatsappVerified: Boolean(cu?.whatsappVerified),
          items: items.map((it) => ({
            id: it.id,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            declaredWeightKg: it.declaredWeightKg,
            verifiedWeightKg: it.verifiedWeightKg,
          })),
        };
      });

      const creditRefs = creditAudits.map((a) => a.entityId).filter((id): id is string => Boolean(id));
      const paymentStatusRows = creditRefs.length
        ? await db
            .select({ paymentRef: payments.paymentRef, status: payments.status })
            .from(payments)
            .where(inArray(payments.paymentRef, creditRefs))
        : [];
      const statusByRef = new Map(paymentStatusRows.map((p) => [p.paymentRef, p.status]));

      const walletCredits = creditAudits.map((a) => {
        const ref = a.entityId || '';
        const status = statusByRef.get(ref) || (a.action === 'DELIVERY_POINT_WALLET_CREDIT' ? 'CONFIRMED' : 'PENDING_ADMIN_APPROVAL');
        return {
          id: a.id,
          paymentRef: ref,
          customerMarketId: String(a.newValue?.customerMarketId ?? ''),
          creditedAmount: String(a.newValue?.creditedAmount ?? a.newValue?.amount ?? '0.00'),
          receiptRef: String(a.newValue?.receiptRef ?? ''),
          balanceAfter: String(a.newValue?.balanceAfter ?? a.newValue?.currentBalance ?? '0.00'),
          status,
          staffEmail: a.actorEmail,
          notes: a.reason,
          createdAt: a.createdAt,
        };
      });
      const totalCashCredited = walletCredits
        .filter((c) => c.status === 'CONFIRMED')
        .reduce((s, c) => s + Number(c.creditedAmount), 0);
      res.json({
        facilityType: 'DELIVERY_POINT',
        facility,
        orders,
        proofsOfDelivery: pods,
        walletCredits,
        totalCashCredited: totalCashCredited.toFixed(2),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load facility workspace.');
    }
  },
);

app.post(
  '/api/ops/collection/inspect',
  requireRoles('COLLECTION_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      const schema = z.object({
        subOrderId: z.string().uuid(),
        actualQty: z.number().int().min(0),
        actualWeightKg: z.number().min(0),
        condition: z.enum(['GOOD', 'MINOR_DAMAGE', 'DAMAGED', 'SPOILED']),
        decision: z.enum(['ACCEPTED', 'REJECTED', 'REVIEW_REQUIRED']),
        notes: z.string().max(600).optional(),
      });
      const body = schema.parse(req.body);

      const [sub] = await db
        .select()
        .from(traderSubOrders)
        .where(
          and(
            eq(traderSubOrders.id, body.subOrderId),
            eq(traderSubOrders.assignedCollectionCentreId, admin.assignedFacilityId!),
          ),
        )
        .limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Sub-order not assigned to your collection centre.' });
        return;
      }

      const items = await db.select().from(orderItems).where(eq(orderItems.subOrderId, sub.id));
      const declaredQty = items.reduce((a, b) => a + b.quantity, 0);
      const declaredWeightKg = items.reduce((a, b) => a + Number(b.declaredWeightKg), 0);
      const settings = await getSettings();
      const tolPct = Number(settings.weightDiscrepancyTolerancePct);
      const weightDiffPct = declaredWeightKg > 0 ? Math.abs(body.actualWeightKg - declaredWeightKg) / declaredWeightKg * 100 : 0;
      const discrepancyFlagged = body.actualQty !== declaredQty || weightDiffPct > tolPct || body.condition !== 'GOOD';

      const [record] = await db
        .insert(inspectionRecords)
        .values({
          subOrderId: sub.id,
          collectionCentreId: admin.assignedFacilityId!,
          inspectorUserId: req.actor!.userId,
          declaredQty,
          actualQty: body.actualQty,
          declaredWeightKg: declaredWeightKg.toFixed(2),
          actualWeightKg: body.actualWeightKg.toFixed(2),
          condition: body.condition,
          discrepancyFlagged,
          decision: body.decision,
          notes: body.notes?.trim() ?? '',
        })
        .returning();

      const nextStatus =
        body.decision === 'ACCEPTED'
          ? 'AWAITING_FLEET_COLLECTION'
          : body.decision === 'REJECTED'
            ? 'DISCREPANCY_FLAGGED'
            : 'UNDER_ADMINISTRATIVE_REVIEW';
      const nextEarnings =
        sub.earningsStatus === 'PAID'
          ? 'PAID'
          : body.decision === 'ACCEPTED' && !discrepancyFlagged
            ? 'VERIFIED_EARNINGS'
            : 'DISCREPANCY_UNDER_REVIEW';

      await db
        .update(traderSubOrders)
        .set({ status: nextStatus, earningsStatus: nextEarnings, updatedAt: new Date() })
        .where(eq(traderSubOrders.id, sub.id));

      if (body.decision === 'ACCEPTED') {
        const [parent] = await db.select().from(parentOrders).where(eq(parentOrders.id, sub.parentOrderId)).limit(1);
        if (parent) {
          await db.insert(deliveryJobs).values({
            jobCode: await generateRef('JOB'),
            subOrderId: sub.id,
            parentOrderId: parent.id,
            originCollectionCentreId: admin.assignedFacilityId!,
            destinationDeliveryPointId: parent.snapshotDeliveryPointId,
            deliveryMethod: parent.deliveryMethod,
            serviceLevel: parent.serviceLevel,
            status: 'AWAITING_FLEET_COLLECTION',
          });
        }
      }

      await db.insert(orderStatusEvents).values({
        parentOrderId: sub.parentOrderId,
        subOrderId: sub.id,
        customerMarketId: sub.customerMarketId,
        traderMarketId: sub.traderMarketId,
        actingUserId: req.actor!.userId,
        actingRole: 'COLLECTION_POINT_ADMIN',
        previousStatus: sub.status,
        newStatus: nextStatus,
        facilityCode: sub.snapshotCollectionCode,
        notes: `Inspection ${body.decision}. Actual weight: ${body.actualWeightKg}kg vs declared ${declaredWeightKg.toFixed(2)}kg.${discrepancyFlagged ? ' Discrepancy flagged.' : ''}`,
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'COLLECTION_POINT_ADMIN',
        action: 'COLLECTION_INSPECTION_RECORDED',
        entityType: 'trader_sub_orders',
        entityId: sub.subOrderRef,
        facilityCode: sub.snapshotCollectionCode,
        newValue: { decision: body.decision, actualQty: body.actualQty, actualWeightKg: body.actualWeightKg, discrepancyFlagged },
        reason: body.notes ?? null,
      });

      res.status(201).json({ record, status: nextStatus, discrepancyFlagged });
    } catch (err) {
      handleRouteError(res, err, 'Failed to record inspection.');
    }
  },
);

// Collection Manager confirms whether products were collected or NOT collected, with evidence
app.post(
  '/api/ops/collection/confirm-collection',
  requireRoles('COLLECTION_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      const schema = z.object({
        subOrderId: z.string().uuid(),
        status: z.enum(['COLLECTED', 'NOT_COLLECTED']),
        evidenceUrl: z.string().max(750_000).nullable().optional(),
        notes: z.string().max(600).optional(),
      });
      const body = schema.parse(req.body);

      const evCheck = validateSafeEvidenceUrl(body.evidenceUrl);
      if (!evCheck.ok) {
        res.status(400).json({ error: evCheck.error });
        return;
      }
      if (body.status === 'NOT_COLLECTED' && !evCheck.value && !(body.notes && body.notes.trim().length >= 5)) {
        res.status(400).json({ error: 'Provide photo evidence or a brief note explaining why collection was not made.' });
        return;
      }

      const [sub] = await db
        .select()
        .from(traderSubOrders)
        .where(
          and(
            eq(traderSubOrders.id, body.subOrderId),
            eq(traderSubOrders.assignedCollectionCentreId, admin.assignedFacilityId!),
          ),
        )
        .limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Sub-order not assigned to your collection centre.' });
        return;
      }

      const now = new Date();
      const [updated] = await db
        .update(traderSubOrders)
        .set({
          collectionStatus: body.status,
          collectionConfirmedAt: now,
          collectionEvidenceUrl: evCheck.value,
          collectionNotes: body.notes?.trim() || null,
          collectionConfirmedByUserId: req.actor!.userId,
          updatedAt: now,
        })
        .where(eq(traderSubOrders.id, sub.id))
        .returning();

      const eventStatus = body.status === 'COLLECTED' ? 'COLLECTION_CONFIRMED_BY_MANAGER' : 'COLLECTION_NOT_MADE';
      const noteText =
        body.status === 'COLLECTED'
          ? `Collection Manager confirmed products collected with evidence.${body.notes?.trim() ? ` ${body.notes.trim()}` : ''}`
          : `Collection Manager reported collection NOT made.${body.notes?.trim() ? ` Reason: ${body.notes.trim()}` : ''}`;

      await db.insert(orderStatusEvents).values({
        parentOrderId: sub.parentOrderId,
        subOrderId: sub.id,
        customerMarketId: sub.customerMarketId,
        traderMarketId: sub.traderMarketId,
        actingUserId: req.actor!.userId,
        actingRole: 'COLLECTION_POINT_ADMIN',
        previousStatus: sub.status,
        newStatus: eventStatus,
        facilityCode: sub.snapshotCollectionCode,
        notes: noteText,
        evidenceUrl: evCheck.value,
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'COLLECTION_POINT_ADMIN',
        action: body.status === 'COLLECTED' ? 'COLLECTION_MADE_CONFIRMED' : 'COLLECTION_NOT_MADE_REPORTED',
        entityType: 'trader_sub_orders',
        entityId: sub.subOrderRef,
        facilityCode: sub.snapshotCollectionCode,
        newValue: {
          collectionStatus: body.status,
          hasEvidence: Boolean(evCheck.value),
          notes: body.notes?.trim() || null,
        },
      });

      // Notify trader
      const [tr] = await db.select({ userId: traderProfiles.userId }).from(traderProfiles).where(eq(traderProfiles.id, sub.traderId)).limit(1);
      if (tr) {
        await db.insert(notifications).values({
          userId: tr.userId,
          title: body.status === 'COLLECTED' ? `Collection confirmed: ${sub.subOrderRef}` : `Collection issue: ${sub.subOrderRef}`,
          message: noteText,
          linkPath: '/trader',
        });
      }

      // Notify customer if collection was not made
      if (body.status === 'NOT_COLLECTED') {
        const [parent] = await db.select({ customerId: parentOrders.customerId }).from(parentOrders).where(eq(parentOrders.id, sub.parentOrderId)).limit(1);
        if (parent) {
          const [cp] = await db.select({ userId: customerProfiles.userId }).from(customerProfiles).where(eq(customerProfiles.id, parent.customerId)).limit(1);
          if (cp) {
            await db.insert(notifications).values({
              userId: cp.userId,
              title: `Update on order ${sub.subOrderRef}`,
              message: noteText,
              linkPath: '/orders',
            });
          }
        }
      }

      res.json({ subOrder: updated });
    } catch (err) {
      handleRouteError(res, err, 'Failed to record collection confirmation.');
    }
  },
);

app.post(
  '/api/ops/delivery/confirm-arrival',
  requireRoles('DELIVERY_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      const schema = z.object({ parentOrderId: z.string().uuid() });
      const body = schema.parse(req.body);
      const [ord] = await db
        .select()
        .from(parentOrders)
        .where(
          and(
            eq(parentOrders.id, body.parentOrderId),
            eq(parentOrders.snapshotDeliveryPointId, admin.assignedFacilityId!),
          ),
        )
        .limit(1);
      if (!ord) {
        res.status(404).json({ error: 'Order not assigned to your delivery point.' });
        return;
      }
      await db
        .update(parentOrders)
        .set({ status: 'READY_FOR_CUSTOMER_PICKUP', updatedAt: new Date() })
        .where(eq(parentOrders.id, ord.id));

      await db.insert(orderStatusEvents).values({
        parentOrderId: ord.id,
        customerMarketId: ord.customerMarketId,
        actingUserId: req.actor!.userId,
        actingRole: 'DELIVERY_POINT_ADMIN',
        previousStatus: ord.status,
        newStatus: 'READY_FOR_CUSTOMER_PICKUP',
        facilityCode: ord.snapshotDeliveryCode,
        notes: 'Parcel confirmed arrived at Delivery Point and ready for pickup.',
      });

      res.json({ ok: true, status: 'READY_FOR_CUSTOMER_PICKUP' });
    } catch (err) {
      handleRouteError(res, err, 'Failed to confirm parcel arrival.');
    }
  },
);

app.post(
  '/api/ops/delivery/release',
  requireRoles('DELIVERY_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      const schema = z.object({
        parentOrderId: z.string().uuid(),
        pickupPin: z.string().length(4),
        recipientName: z.string().min(2).max(120),
        signatureText: z.string().min(2).max(120),
        notes: z.string().max(400).optional(),
      });
      const body = schema.parse(req.body);

      const [ord] = await db
        .select()
        .from(parentOrders)
        .where(
          and(
            eq(parentOrders.id, body.parentOrderId),
            eq(parentOrders.snapshotDeliveryPointId, admin.assignedFacilityId!),
          ),
        )
        .limit(1);
      if (!ord) {
        res.status(404).json({ error: 'Order not assigned to your delivery point.' });
        return;
      }

      const pinAttemptKey = `pickup_pin:${ord.id}`;
      const pinGate = checkInMemoryAttemptLimit(pinAttemptKey, 5, 15 * 60 * 1000);
      if (!pinGate.allowed) {
        res.setHeader('Retry-After', String(pinGate.retryAfterSec || 900));
        res.status(429).json({ error: 'Too many invalid Pickup PIN attempts for this order. Please wait 15 minutes or contact Head Admin.' });
        return;
      }

      if (!verifyPin(body.pickupPin, ord.pickupPinHash)) {
        recordInMemoryFailure(pinAttemptKey, 15 * 60 * 1000);
        res.status(403).json({ error: 'Invalid Pickup PIN. Never release a parcel based on Market ID alone.' });
        return;
      }
      clearInMemoryFailures(pinAttemptKey);

      const [pod] = await db
        .insert(proofOfDelivery)
        .values({
          parentOrderId: ord.id,
          deliveryPointId: admin.assignedFacilityId!,
          releasedByUserId: req.actor!.userId,
          recipientName: body.recipientName.trim(),
          pinVerified: true,
          signatureText: body.signatureText.trim(),
          notes: body.notes?.trim() ?? '',
        })
        .returning();

      const now = new Date();
      await db
        .update(parentOrders)
        .set({ status: 'DELIVERY_COMPLETED', deliveryOtpConfirmedAt: now, updatedAt: now })
        .where(eq(parentOrders.id, ord.id));

      await db
        .update(traderSubOrders)
        .set({ status: 'DELIVERY_COMPLETED', updatedAt: now })
        .where(eq(traderSubOrders.parentOrderId, ord.id));

      const subs = await db.select({ id: traderSubOrders.id }).from(traderSubOrders).where(eq(traderSubOrders.parentOrderId, ord.id));
      const releasedItems = subs.length
        ? await db.select().from(orderItems).where(inArray(orderItems.subOrderId, subs.map((s) => s.id)))
        : [];

      await db.insert(orderStatusEvents).values({
        parentOrderId: ord.id,
        customerMarketId: ord.customerMarketId,
        actingUserId: req.actor!.userId,
        actingRole: 'DELIVERY_POINT_ADMIN',
        previousStatus: ord.status,
        newStatus: 'DELIVERY_COMPLETED',
        facilityCode: ord.snapshotDeliveryCode,
        notes: `Customer confirmation OTP verified. Released to ${body.recipientName.trim()}.`,
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'DELIVERY_POINT_ADMIN',
        action: 'PARCEL_RELEASED_PIN_VERIFIED',
        entityType: 'parent_orders',
        entityId: ord.orderRef,
        facilityCode: ord.snapshotDeliveryCode,
        newValue: { recipientName: body.recipientName.trim(), pinVerified: true },
      });

      res.status(201).json({
        proofOfDelivery: pod,
        status: 'DELIVERY_COMPLETED',
        deliveryOtpConfirmedAt: now.toISOString(),
        items: releasedItems.map((it) => ({
          id: it.id,
          productName: it.productName,
          quantity: it.quantity,
          unit: it.unit,
          declaredWeightKg: it.declaredWeightKg,
          verifiedWeightKg: it.verifiedWeightKg,
        })),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to release parcel.');
    }
  },
);

// Collection Point Admin: Settle physical payment to trader strictly AFTER final product confirmation
app.post(
  '/api/ops/collection/settle-trader',
  requireRoles('COLLECTION_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      if (!admin.assignedFacilityId) {
        res.status(400).json({ error: 'No collection centre assigned to your account.' });
        return;
      }
      const schema = z.object({
        subOrderId: z.string().uuid(),
        method: z.enum(['OFFICE_CASH', 'MOMO', 'BANK']).default('OFFICE_CASH'),
        receiptRef: z.string().trim().min(2).max(80),
        notes: z.string().max(400).optional(),
      });
      const body = schema.parse(req.body);
      const settings = await getSettings();

      const result = await db.transaction(async (tx) => {
        const [sub] = await tx
          .select()
          .from(traderSubOrders)
          .where(
            and(
              eq(traderSubOrders.id, body.subOrderId),
              eq(traderSubOrders.assignedCollectionCentreId, admin.assignedFacilityId!),
            ),
          )
          .for('update')
          .limit(1);

        if (!sub) {
          throw Object.assign(new Error('Sub-order not assigned to your collection centre.'), { statusCode: 404 });
        }
        if (sub.earningsStatus === 'PAID') {
          throw Object.assign(new Error('Trader has already been physically settled for this sub-order.'), { statusCode: 409 });
        }

        const [parent] = await tx
          .select()
          .from(parentOrders)
          .where(eq(parentOrders.id, sub.parentOrderId))
          .limit(1);
        if (!parent || parent.paymentStatus !== 'CONFIRMED') {
          throw Object.assign(
            new Error('Customer payment is not confirmed yet. Cannot settle trader before payment clears.'),
            { statusCode: 400 },
          );
        }

        const [acceptedInspection] = await tx
          .select()
          .from(inspectionRecords)
          .where(
            and(
              eq(inspectionRecords.subOrderId, sub.id),
              eq(inspectionRecords.collectionCentreId, admin.assignedFacilityId!),
              eq(inspectionRecords.decision, 'ACCEPTED'),
            ),
          )
          .limit(1);

        if (!acceptedInspection || sub.earningsStatus !== 'VERIFIED_EARNINGS') {
          throw Object.assign(
            new Error('Final product inspection confirmation (ACCEPTED with verified earnings) is required before settling the trader.'),
            { statusCode: 400 },
          );
        }

        const payoutAmount = Math.round(Number(sub.netTraderEarnings) * 100) / 100;
        if (payoutAmount <= 0) {
          throw Object.assign(new Error('Calculated settlement amount must be greater than zero.'), { statusCode: 400 });
        }

        const settlementRef = await generateRef('STL');
        const noteText = `${sub.subOrderRef} · ${sub.snapshotCollectionCode || 'COLLECTION'} · ${body.notes?.trim() || 'Physical settlement after final product confirmation.'}`;

        const [settlement] = await tx
          .insert(traderSettlements)
          .values({
            settlementRef,
            traderId: sub.traderId,
            amount: payoutAmount.toFixed(2),
            method: body.method,
            status: 'PAID',
            authorisedByUserId: req.actor!.userId,
            receiptRef: body.receiptRef,
            notes: noteText,
          })
          .returning();

        await tx
          .update(traderSubOrders)
          .set({ earningsStatus: 'PAID', updatedAt: new Date() })
          .where(eq(traderSubOrders.id, sub.id));

        await tx.insert(ledgerEntries).values({
          entryRef: await generateRef('LDG'),
          category: 'TRADER_SETTLEMENT',
          direction: 'DEBIT',
          amount: payoutAmount.toFixed(2),
          currencyCode: settings.currencyCode,
          parentOrderId: sub.parentOrderId,
          subOrderId: sub.id,
          traderId: sub.traderId,
          description: `Physical settlement (${body.method}) paid to trader ${sub.traderMarketId} at ${sub.snapshotCollectionCode} for ${sub.subOrderRef} (Receipt: ${body.receiptRef}).`,
        });

        await tx.insert(orderStatusEvents).values({
          parentOrderId: sub.parentOrderId,
          subOrderId: sub.id,
          customerMarketId: sub.customerMarketId,
          traderMarketId: sub.traderMarketId,
          actingUserId: req.actor!.userId,
          actingRole: 'COLLECTION_POINT_ADMIN',
          previousStatus: sub.status,
          newStatus: sub.status,
          facilityCode: sub.snapshotCollectionCode,
          notes: `Physical payment of ${settings.currencySymbol}${payoutAmount.toFixed(2)} settled to trader (${body.method}, Receipt: ${body.receiptRef}).`,
        });

        const [traderRow] = await tx
          .select({ userId: traderProfiles.userId })
          .from(traderProfiles)
          .where(eq(traderProfiles.id, sub.traderId))
          .limit(1);
        if (traderRow) {
          await tx.insert(notifications).values({
            userId: traderRow.userId,
            title: `Payment Settled: ${sub.subOrderRef}`,
            message: `${settings.currencySymbol}${payoutAmount.toFixed(2)} was settled via ${body.method} at ${sub.snapshotCollectionName || 'Collection Centre'} (Receipt: ${body.receiptRef}).`,
            linkPath: '/trader',
          });
        }

        return { settlement, sub, payoutAmount };
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'COLLECTION_POINT_ADMIN',
        action: 'TRADER_PHYSICAL_SETTLEMENT_PAID',
        entityType: 'trader_settlements',
        entityId: result.settlement.settlementRef,
        facilityCode: result.sub.snapshotCollectionCode,
        previousValue: { earningsStatus: 'VERIFIED_EARNINGS' },
        newValue: {
          earningsStatus: 'PAID',
          subOrderRef: result.sub.subOrderRef,
          traderMarketId: result.sub.traderMarketId,
          amount: result.payoutAmount.toFixed(2),
          method: body.method,
          receiptRef: body.receiptRef,
        },
        reason: body.notes ?? null,
      });

      res.status(201).json({ settlement: result.settlement, earningsStatus: 'PAID' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status) {
        res.status(status).json({ error: (err as Error).message });
        return;
      }
      handleRouteError(res, err, 'Failed to record physical trader settlement.');
    }
  },
);

// Delivery Point Admin: Lookup customer strictly for funding credit (minimal fields)
app.get(
  '/api/ops/delivery/lookup-customer',
  requireRoles('DELIVERY_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const q = String(req.query['q'] ?? '').trim();
      if (q.length < 3) {
        res.status(400).json({ error: 'Enter at least 3 characters (Market ID or email).' });
        return;
      }
      const rows = await db
        .select({
          customerId: customerProfiles.id,
          marketId: customerProfiles.marketId,
          isActivated: customerProfiles.isActivated,
          fullName: users.fullName,
          email: users.email,
        })
        .from(customerProfiles)
        .innerJoin(users, eq(customerProfiles.userId, users.id))
        .where(
          or(
            ilike(customerProfiles.marketId, `%${q}%`),
            ilike(users.email, `%${q}%`),
            ilike(users.fullName, `%${q}%`),
          ),
        )
        .limit(8);

      const enriched = await Promise.all(
        rows.map(async (r) => ({
          customerId: r.customerId,
          marketId: r.marketId,
          fullName: r.fullName,
          isActivated: r.isActivated,
          walletBalance: (await getCustomerWalletBalance(r.customerId)).toFixed(2),
        })),
      );
      res.json({ customers: enriched });
    } catch (err) {
      handleRouteError(res, err, 'Customer lookup failed.');
    }
  },
);

// Delivery Point Admin: STRICTLY CREDIT-ONLY customer wallet funding
app.post(
  '/api/ops/delivery/credit-customer',
  requireRoles('DELIVERY_POINT_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.actor!.adminAccount!;
      if (!admin.assignedFacilityId) {
        res.status(400).json({ error: 'No delivery point assigned to your account.' });
        return;
      }
      const schema = z.object({
        customerMarketId: z.string().trim().min(3).max(40),
        amount: z.number().finite().min(1, 'Credit amount must be at least 1.00').max(50000),
        receiptRef: z.string().trim().min(2, 'Cash receipt reference is required').max(80),
        notes: z.string().max(300).optional(),
      });
      const body = schema.parse(req.body);
      const creditAmount = Math.round(body.amount * 100) / 100;
      if (creditAmount <= 0) {
        res.status(400).json({ error: 'Delivery Point Admins can only credit positive amounts.' });
        return;
      }

      const [facility] = await db
        .select()
        .from(deliveryPoints)
        .where(eq(deliveryPoints.id, admin.assignedFacilityId))
        .limit(1);
      if (!facility) {
        res.status(404).json({ error: 'Assigned delivery point not found.' });
        return;
      }

      const settings = await getSettings();
      const normalizedMarketId = body.customerMarketId.toUpperCase();
      const normalizedReceipt = body.receiptRef.toUpperCase().replace(/\s+/g, '-');
      const idempotencyKey = `dp-credit-${facility.deliveryCode}-${normalizedReceipt}`;

      const result = await db.transaction(async (tx) => {
        const [dup] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.idempotencyKey, idempotencyKey))
          .limit(1);
        if (dup) {
          throw Object.assign(new Error(`Receipt ${body.receiptRef} has already been credited at this delivery point.`), { statusCode: 409 });
        }

        const [cp] = await tx
          .select()
          .from(customerProfiles)
          .where(sql`UPPER(${customerProfiles.marketId}) = ${normalizedMarketId}`)
          .for('update')
          .limit(1);
        if (!cp) {
          throw Object.assign(new Error(`No customer found with Market ID ${normalizedMarketId}.`), { statusCode: 404 });
        }

        const previousBalance = await getCustomerWalletBalance(cp.id, tx);
        const paymentRef = await generateRef('WLC');

        const [payment] = await tx
          .insert(payments)
          .values({
            paymentRef,
            idempotencyKey,
            userId: cp.userId,
            purpose: 'WALLET_TOPUP',
            provider: 'DELIVERY_POINT_CASH',
            providerTransactionId: body.receiptRef,
            amount: creditAmount.toFixed(2),
            currencyCode: settings.currencyCode,
            status: 'PENDING_ADMIN_APPROVAL',
            rawStatusNote: `Cash deposit logged at ${facility.name} (${facility.deliveryCode}) by ${admin.staffCode}. Receipt: ${body.receiptRef}.${body.notes?.trim() ? ` Notes: ${body.notes.trim()}` : ''} Awaiting Head Admin confirmation to credit balance.`,
          })
          .returning();

        await tx.insert(notifications).values({
          userId: cp.userId,
          title: 'Cash Deposit Received (Pending Approval)',
          message: `Your cash deposit of ${settings.currencySymbol}${creditAmount.toFixed(2)} at ${facility.name} (${facility.deliveryCode}) was logged (Receipt: ${body.receiptRef}, Ref: ${paymentRef}). It will appear in your balance once confirmed by the Head Admin.`,
          linkPath: '/wallet',
        });

        const headAdmins = await tx
          .select({ userId: adminAccounts.userId })
          .from(adminAccounts)
          .where(and(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'), eq(adminAccounts.active, true)));

        if (headAdmins.length > 0) {
          await tx.insert(notifications).values(
            headAdmins.map((ha) => ({
              userId: ha.userId,
              title: `Approve Store Credit Deposit (${paymentRef})`,
              message: `${facility.name} (${facility.deliveryCode}) logged ${settings.currencySymbol}${creditAmount.toFixed(2)} cash for ${cp.marketId}. Receipt: ${body.receiptRef}.`,
              linkPath: '/admin',
            })),
          );
        }

        return { payment, cp, previousBalance };
      });

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'DELIVERY_POINT_ADMIN',
        action: 'DELIVERY_POINT_WALLET_DEPOSIT_SUBMITTED',
        entityType: 'payments',
        entityId: result.payment.paymentRef,
        facilityCode: facility.deliveryCode,
        previousValue: { balance: result.previousBalance.toFixed(2), customerMarketId: result.cp.marketId },
        newValue: {
          currentBalance: result.previousBalance.toFixed(2),
          creditedAmount: creditAmount.toFixed(2),
          customerMarketId: result.cp.marketId,
          receiptRef: body.receiptRef,
          paymentRef: result.payment.paymentRef,
          status: 'PENDING_ADMIN_APPROVAL',
        },
        reason: body.notes?.trim() ?? null,
      });

      res.status(201).json({
        ok: true,
        status: 'PENDING_ADMIN_APPROVAL',
        payment: result.payment,
        customerMarketId: result.cp.marketId,
        creditedAmount: creditAmount.toFixed(2),
        previousBalance: result.previousBalance.toFixed(2),
        balanceAfter: result.previousBalance.toFixed(2),
        message: 'Cash deposit logged and sent to the Head Admin for approval and crediting.',
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status) {
        res.status(status).json({ error: (err as Error).message });
        return;
      }
      handleRouteError(res, err, 'Failed to credit customer balance.');
    }
  },
);

// ── Main Head Admin Global Control Centre (/admin) ───────────────────────────
app.get('/api/admin/overview', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [
      customerCount,
      traderRows,
      orderRows,
      liveRows,
      disputeRows,
      colRows,
      dpRows,
      vehicleRows,
      driverRows,
      paymentRows,
      ledgerRows,
      settlementRows,
      settings,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(customerProfiles),
      loadAllTradersSafe(),
      loadParentOrdersSafe(),
      loadActiveLiveSessionsSafe(),
      db.select().from(disputes),
      db.select().from(collectionCentres),
      db.select().from(deliveryPoints),
      db.select().from(vehicles),
      db.select().from(drivers),
      db.select().from(payments),
      db.select().from(ledgerEntries),
      db.select().from(traderSettlements),
      getSettings(),
    ]);

    const totalSales = orderRows.reduce((s, o) => s + Number(o.subtotalAmount), 0);
    const deliveryRevenue = orderRows.reduce((s, o) => s + Number(o.deliveryFeeAmount), 0);
    const completedOrders = orderRows.filter((o) => o.status === 'DELIVERY_COMPLETED').length;
    const inTransitOrders = orderRows.filter((o) =>
      ['IN_TRANSIT', 'DISPATCHED', 'AWAITING_FLEET_COLLECTION', 'READY_FOR_CUSTOMER_PICKUP'].includes(o.status),
    ).length;

    const totalCustomerWalletBalances = ledgerRows
      .filter((l) => (WALLET_LEDGER_CATEGORIES as readonly string[]).includes(l.category))
      .reduce((s, l) => s + (l.direction === 'CREDIT' ? Number(l.amount) : -Number(l.amount)), 0);
    const totalDeliveryPointCredits = paymentRows
      .filter((p) => p.purpose === 'WALLET_TOPUP' && p.provider === 'DELIVERY_POINT_CASH' && p.status === 'CONFIRMED')
      .reduce((s, p) => s + Number(p.amount), 0);
    const totalTraderSettlementsPaid = settlementRows
      .filter((st) => st.status === 'PAID')
      .reduce((s, st) => s + Number(st.amount), 0);
    const totalPlatformEncounterFees = ledgerRows
      .filter((l) => l.category === 'PLATFORM_FEE')
      .reduce((s, l) => s + Number(l.amount), 0);

    res.json({
      kpis: {
        totalCustomers: customerCount[0]?.count ?? 0,
        totalTraders: traderRows.length,
        pendingTraders: traderRows.filter((t) => t.verificationStatus === 'PENDING_VERIFICATION').length,
        approvedTraders: traderRows.filter((t) => t.verificationStatus === 'APPROVED').length,
        activeLiveSessions: liveRows.length,
        currentLiveViewers: liveRows.reduce((s, l) => s + l.viewerCount, 0),
        totalOrders: orderRows.length,
        completedOrders,
        inTransitOrders,
        pendingOrders: orderRows.length - completedOrders - inTransitOrders,
        openDisputes: disputeRows.filter((d) => d.status === 'OPEN').length,
        totalSales,
        deliveryRevenue,
        collectionCentresCount: colRows.filter((c) => c.active).length,
        deliveryPointsCount: dpRows.filter((d) => d.active).length,
        vehiclesCount: vehicleRows.length,
        driversCount: driverRows.length,
        confirmedPayments: paymentRows.filter((p) => p.status === 'CONFIRMED').length,
        totalCustomerWalletBalances: Math.round(totalCustomerWalletBalances * 100) / 100,
        totalDeliveryPointCredits: Math.round(totalDeliveryPointCredits * 100) / 100,
        totalTraderSettlementsPaid: Math.round(totalTraderSettlementsPaid * 100) / 100,
        totalPlatformEncounterFees: Math.round(totalPlatformEncounterFees * 100) / 100,
        totalLedgerEntries: ledgerRows.length,
      },
      settings,
      providers: {
        video: getLiveVideoProviderStatus(),
        paymentsConfigured: getPaystackStatus().configured,
        payments: getPaystackStatus(),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load admin overview.');
  }
});

// Master Admin: Complete view of Customer Balances, Delivery Point Credits, Trader Settlements & Ledger
// ── Head Admin: Pending Delivery Point Cash Deposits & Live Safety Reports ───
app.get('/api/admin/wallet-deposits', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: payments.id,
        paymentRef: payments.paymentRef,
        userId: payments.userId,
        amount: payments.amount,
        currencyCode: payments.currencyCode,
        receiptRef: payments.providerTransactionId,
        status: payments.status,
        note: payments.rawStatusNote,
        createdAt: payments.createdAt,
        updatedAt: payments.updatedAt,
        customerMarketId: customerProfiles.marketId,
        customerId: customerProfiles.id,
        customerName: users.fullName,
        customerEmail: users.email,
      })
      .from(payments)
      .leftJoin(users, eq(payments.userId, users.id))
      .leftJoin(customerProfiles, eq(payments.userId, customerProfiles.userId))
      .where(and(eq(payments.purpose, 'WALLET_TOPUP'), eq(payments.provider, 'DELIVERY_POINT_CASH')))
      .orderBy(desc(payments.createdAt))
      .limit(100);

    const enriched = await Promise.all(
      rows.map(async (r) => ({
        ...r,
        currentBalance: r.customerId ? (await getCustomerWalletBalance(r.customerId)).toFixed(2) : '0.00',
      })),
    );
    enriched.sort((a, b) => {
      if (a.status === 'PENDING_ADMIN_APPROVAL' && b.status !== 'PENDING_ADMIN_APPROVAL') return -1;
      if (b.status === 'PENDING_ADMIN_APPROVAL' && a.status !== 'PENDING_ADMIN_APPROVAL') return 1;
      return 0;
    });
    res.json({ deposits: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load store credit deposit requests.');
  }
});

app.post('/api/admin/wallet-deposits/:id/decision', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      decision: z.enum(['APPROVE', 'REJECT']),
      notes: z.string().trim().max(300).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const settings = await getSettings();

    const result = await db.transaction(async (tx) => {
      const [pay] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, req.params.id))
        .for('update')
        .limit(1);
      if (!pay || pay.purpose !== 'WALLET_TOPUP' || pay.provider !== 'DELIVERY_POINT_CASH') {
        throw Object.assign(new Error('Cash deposit request not found.'), { statusCode: 404 });
      }
      if (pay.status !== 'PENDING_ADMIN_APPROVAL') {
        throw Object.assign(new Error(`Deposit is already ${pay.status}.`), { statusCode: 409 });
      }

      const [cp] = await tx
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, pay.userId))
        .for('update')
        .limit(1);
      if (!cp) {
        throw Object.assign(new Error('Customer profile not found.'), { statusCode: 404 });
      }

      const prevBalance = await getCustomerWalletBalance(cp.id, tx);
      const amountNum = Math.round(Number(pay.amount) * 100) / 100;

      if (body.decision === 'APPROVE') {
        const [updated] = await tx
          .update(payments)
          .set({
            status: 'CONFIRMED',
            rawStatusNote: `${pay.rawStatusNote || ''} | Approved by Head Admin (${req.actor!.email})${body.notes ? `: ${body.notes}` : ''}`.trim(),
            updatedAt: new Date(),
          })
          .where(eq(payments.id, pay.id))
          .returning();

        await tx.insert(ledgerEntries).values({
          entryRef: await generateRef('LDG'),
          category: 'CUSTOMER_WALLET_TOPUP',
          direction: 'CREDIT',
          amount: amountNum.toFixed(2),
          currencyCode: pay.currencyCode,
          customerId: cp.id,
          description: `Approved Delivery Point cash deposit · Ref: ${pay.paymentRef} · Receipt: ${pay.providerTransactionId || 'N/A'}${body.notes ? ` · ${body.notes}` : ''}`,
        });

        const balanceAfter = Math.round((prevBalance + amountNum) * 100) / 100;
        await tx.insert(notifications).values({
          userId: cp.userId,
          title: 'Shopping Balance Credited',
          message: `Your cash deposit of ${settings.currencySymbol}${amountNum.toFixed(2)} (Ref: ${pay.paymentRef}) has been approved by the Head Admin. New balance: ${settings.currencySymbol}${balanceAfter.toFixed(2)}.`,
          linkPath: '/wallet',
        });

        return { payment: updated, customerMarketId: cp.marketId, prevBalance, balanceAfter, decision: 'APPROVE' as const };
      }

      const [rejected] = await tx
        .update(payments)
        .set({
          status: 'FAILED',
          rawStatusNote: `${pay.rawStatusNote || ''} | Rejected by Head Admin (${req.actor!.email})${body.notes ? `: ${body.notes}` : ''}`.trim(),
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pay.id))
        .returning();

      await tx.insert(notifications).values({
        userId: cp.userId,
        title: 'Cash Deposit Request Rejected',
        message: `Your cash deposit ${pay.paymentRef} (${settings.currencySymbol}${amountNum.toFixed(2)}) could not be approved.${body.notes ? ` Reason: ${body.notes}` : ' Please contact your Delivery Point.'}`,
        linkPath: '/wallet',
      });

      return { payment: rejected, customerMarketId: cp.marketId, prevBalance, balanceAfter: prevBalance, decision: 'REJECT' as const };
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: result.decision === 'APPROVE' ? 'DELIVERY_POINT_WALLET_CREDIT_APPROVED' : 'DELIVERY_POINT_WALLET_CREDIT_REJECTED',
      entityType: 'payments',
      entityId: result.payment.paymentRef,
      previousValue: { status: 'PENDING_ADMIN_APPROVAL', balance: result.prevBalance.toFixed(2) },
      newValue: {
        status: result.payment.status,
        creditedAmount: result.payment.amount,
        balanceAfter: result.balanceAfter.toFixed(2),
        customerMarketId: result.customerMarketId,
      },
      reason: body.notes ?? null,
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    handleRouteError(res, err, 'Could not process deposit decision.');
  }
});

app.get('/api/admin/live-reports', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const reports = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'LIVE_CONTENT_REPORTED'))
      .orderBy(desc(auditEvents.createdAt))
      .limit(100);
    res.json({ reports });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load live room reports.');
  }
});

app.get('/api/admin/ledger', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const q = String(req.query['q'] ?? '').trim().toLowerCase();
    const [customers, traders, staffUsers, allLedger, allPayments, allSettlements, balanceAgg] = await Promise.all([
      db
        .select({
          customerId: customerProfiles.id,
          userId: customerProfiles.userId,
          marketId: customerProfiles.marketId,
          isActivated: customerProfiles.isActivated,
          fullName: users.fullName,
          email: users.email,
        })
        .from(customerProfiles)
        .innerJoin(users, eq(customerProfiles.userId, users.id))
        .orderBy(desc(customerProfiles.createdAt)),
      db.select({ id: traderProfiles.id, marketId: traderProfiles.marketId, businessName: traderProfiles.businessName }).from(traderProfiles),
      db.select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role }).from(users),
      db.select().from(ledgerEntries).orderBy(desc(ledgerEntries.createdAt)).limit(250),
      db.select().from(payments).orderBy(desc(payments.createdAt)).limit(200),
      db.select().from(traderSettlements).orderBy(desc(traderSettlements.createdAt)).limit(200),
      db
        .select({
          customerId: ledgerEntries.customerId,
          totalCredited: sql<string>`COALESCE(SUM(CASE WHEN ${ledgerEntries.direction} = 'CREDIT' THEN ${ledgerEntries.amount}::numeric ELSE 0 END), 0)::text`,
          totalSpent: sql<string>`COALESCE(SUM(CASE WHEN ${ledgerEntries.direction} = 'DEBIT' THEN ${ledgerEntries.amount}::numeric ELSE 0 END), 0)::text`,
        })
        .from(ledgerEntries)
        .where(inArray(ledgerEntries.category, [...WALLET_LEDGER_CATEGORIES]))
        .groupBy(ledgerEntries.customerId),
    ]);

    const customerMap = new Map(customers.map((c) => [c.customerId, c]));
    const customerByUserMap = new Map(customers.map((c) => [c.userId, c]));
    const traderMap = new Map(traders.map((t) => [t.id, t]));
    const userMap = new Map(staffUsers.map((u) => [u.id, u]));
    const balanceMap = new Map(
      balanceAgg
        .filter((b): b is { customerId: string; totalCredited: string; totalSpent: string } => Boolean(b.customerId))
        .map((b) => [b.customerId, { totalCredited: Number(b.totalCredited), totalSpent: Number(b.totalSpent) }]),
    );

    const customerBalances = customers
      .map((c) => {
        const agg = balanceMap.get(c.customerId) ?? { totalCredited: 0, totalSpent: 0 };
        return {
          ...c,
          totalCredited: agg.totalCredited.toFixed(2),
          totalSpent: agg.totalSpent.toFixed(2),
          balance: (agg.totalCredited - agg.totalSpent).toFixed(2),
        };
      })
      .filter((c) => !q || c.marketId.toLowerCase().includes(q) || c.fullName.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));

    const enrichedLedger = allLedger
      .map((l) => {
        const c = l.customerId ? customerMap.get(l.customerId) : undefined;
        const t = l.traderId ? traderMap.get(l.traderId) : undefined;
        return {
          ...l,
          customerMarketId: c?.marketId ?? null,
          customerName: c?.fullName ?? null,
          traderMarketId: t?.marketId ?? null,
          traderName: t?.businessName ?? null,
        };
      })
      .filter(
        (l) =>
          !q ||
          l.entryRef.toLowerCase().includes(q) ||
          l.category.toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q) ||
          (l.customerMarketId?.toLowerCase().includes(q) ?? false) ||
          (l.traderMarketId?.toLowerCase().includes(q) ?? false),
      );

    const enrichedSettlements = allSettlements
      .map((st) => {
        const t = traderMap.get(st.traderId);
        const authUser = st.authorisedByUserId ? userMap.get(st.authorisedByUserId) : undefined;
        return {
          ...st,
          traderMarketId: t?.marketId ?? null,
          traderName: t?.businessName ?? null,
          authorisedByName: authUser?.fullName ?? null,
          authorisedByEmail: authUser?.email ?? null,
        };
      })
      .filter(
        (st) =>
          !q ||
          st.settlementRef.toLowerCase().includes(q) ||
          (st.receiptRef?.toLowerCase().includes(q) ?? false) ||
          (st.traderMarketId?.toLowerCase().includes(q) ?? false) ||
          (st.traderName?.toLowerCase().includes(q) ?? false),
      );

    const enrichedPayments = allPayments
      .map((p) => {
        const c = customerByUserMap.get(p.userId);
        const u = userMap.get(p.userId);
        return {
          ...p,
          customerMarketId: c?.marketId ?? null,
          payerName: u?.fullName ?? null,
          payerEmail: u?.email ?? null,
        };
      })
      .filter(
        (p) =>
          !q ||
          p.paymentRef.toLowerCase().includes(q) ||
          p.purpose.toLowerCase().includes(q) ||
          p.provider.toLowerCase().includes(q) ||
          (p.customerMarketId?.toLowerCase().includes(q) ?? false) ||
          (p.payerEmail?.toLowerCase().includes(q) ?? false),
      );

    res.json({
      customerBalances,
      ledgerEntries: enrichedLedger,
      traderSettlements: enrichedSettlements,
      payments: enrichedPayments,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load financial ledger.');
  }
});

app.get('/api/admin/transactions', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const q = String(req.query['q'] ?? '').trim();
    const orders = q
      ? await db
          .select()
          .from(parentOrders)
          .where(
            or(
              ilike(parentOrders.orderRef, `%${q}%`),
              ilike(parentOrders.customerMarketId, `%${q}%`),
              ilike(parentOrders.snapshotDeliveryCode, `%${q}%`),
              ilike(parentOrders.status, `%${q}%`),
            ),
          )
          .orderBy(desc(parentOrders.createdAt))
          .limit(100)
      : await db.select().from(parentOrders).orderBy(desc(parentOrders.createdAt)).limit(100);

    const enriched = await Promise.all(
      orders.map(async (ord) => ({
        ...ord,
        subOrders: await db.select().from(traderSubOrders).where(eq(traderSubOrders.parentOrderId, ord.id)),
        events: await db
          .select()
          .from(orderStatusEvents)
          .where(eq(orderStatusEvents.parentOrderId, ord.id))
          .orderBy(desc(orderStatusEvents.createdAt)),
      })),
    );
    res.json({ orders: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load transactions.');
  }
});

app.get('/api/admin/customers', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const [
      customerRows,
      userRows,
      regionRows,
      cityRows,
      areaRows,
      orderRows,
      subOrderRows,
      itemRows,
      traderRows,
      podRows,
    ] = await Promise.all([
      db.select().from(customerProfiles).orderBy(desc(customerProfiles.createdAt)),
      loadUsersForAdminSafe(),
      db.select({ id: regions.id, name: regions.name }).from(regions),
      db.select({ id: cities.id, name: cities.name }).from(cities),
      db.select({ id: areas.id, name: areas.name }).from(areas),
      loadParentOrdersSafe(),
      db.select().from(traderSubOrders).orderBy(desc(traderSubOrders.createdAt)),
      db.select().from(orderItems),
      loadAllTradersSafe(),
      db
        .select({
          id: proofOfDelivery.id,
          parentOrderId: proofOfDelivery.parentOrderId,
          recipientName: proofOfDelivery.recipientName,
          pinVerified: proofOfDelivery.pinVerified,
          signatureText: proofOfDelivery.signatureText,
          cashCollectedAmount: proofOfDelivery.cashCollectedAmount,
          notes: proofOfDelivery.notes,
          createdAt: proofOfDelivery.createdAt,
        })
        .from(proofOfDelivery)
        .orderBy(desc(proofOfDelivery.createdAt)),
    ]);

    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const regionMap = new Map(regionRows.map((r) => [r.id, r.name]));
    const cityMap = new Map(cityRows.map((c) => [c.id, c.name]));
    const areaMap = new Map(areaRows.map((a) => [a.id, a.name]));
    const traderMap = new Map(traderRows.map((t) => [t.id, t]));

    const itemsBySubOrder = new Map<string, typeof itemRows>();
    for (const item of itemRows) {
      const list = itemsBySubOrder.get(item.subOrderId) ?? [];
      list.push(item);
      itemsBySubOrder.set(item.subOrderId, list);
    }

    const subOrdersByParent = new Map<string, typeof subOrderRows>();
    for (const sub of subOrderRows) {
      const list = subOrdersByParent.get(sub.parentOrderId) ?? [];
      list.push(sub);
      subOrdersByParent.set(sub.parentOrderId, list);
    }

    const podByParent = new Map<string, (typeof podRows)[number]>();
    for (const pod of podRows) {
      if (!podByParent.has(pod.parentOrderId)) {
        podByParent.set(pod.parentOrderId, pod);
      }
    }

    const ordersByCustomer = new Map<string, typeof orderRows>();
    for (const ord of orderRows) {
      const list = ordersByCustomer.get(ord.customerId) ?? [];
      list.push(ord);
      ordersByCustomer.set(ord.customerId, list);
    }

    const customers = customerRows.map((cp) => {
      const u = userMap.get(cp.userId);
      const custOrders = ordersByCustomer.get(cp.id) ?? [];

      const purchases = custOrders.map((ord) => {
        const subs = subOrdersByParent.get(ord.id) ?? [];
        const pod = podByParent.get(ord.id) ?? null;

        return {
          id: ord.id,
          orderRef: ord.orderRef,
          createdAt: ord.createdAt,
          status: ord.status,
          paymentStatus: ord.paymentStatus,
          deliveryMethod: ord.deliveryMethod,
          serviceLevel: ord.serviceLevel,
          subtotalAmount: ord.subtotalAmount,
          deliveryFeeAmount: ord.deliveryFeeAmount,
          khayaAssistanceFee: ord.khayaAssistanceFee,
          productsHandlingFee: ord.productsHandlingFee,
          serviceFeeTotal: ord.serviceFeeTotal,
          activationFeeAmount: ord.activationFeeAmount,
          totalPayableAmount: ord.totalPayableAmount,
          specialDeliveryRequired: ord.specialDeliveryRequired,
          specialDeliveryNote: ord.specialDeliveryNote,
          deliveryLocation: {
            countryName: ord.snapshotCountryName,
            regionName: ord.snapshotRegionName,
            cityName: ord.snapshotCityName,
            areaName: ord.snapshotAreaName,
            streetAddress: ord.snapshotStreetAddress,
            deliveryPointCode: ord.snapshotDeliveryCode,
            deliveryPointName: ord.snapshotDeliveryPointName,
            deliveryPointAddress: ord.snapshotDeliveryPointAddress,
            deliveredAt: ord.deliveryOtpConfirmedAt,
          },
          proofOfDelivery: pod
            ? {
                recipientName: pod.recipientName,
                pinVerified: pod.pinVerified,
                signatureText: pod.signatureText,
                cashCollectedAmount: pod.cashCollectedAmount,
                notes: pod.notes,
                releasedAt: pod.createdAt,
              }
            : null,
          traders: subs.map((sub) => {
            const tr = traderMap.get(sub.traderId);
            const trUser = tr ? userMap.get(tr.userId) : undefined;
            const subItems = itemsBySubOrder.get(sub.id) ?? [];

            return {
              subOrderId: sub.id,
              subOrderRef: sub.subOrderRef,
              status: sub.status,
              earningsStatus: sub.earningsStatus,
              collectionStatus: sub.collectionStatus,
              grossAmount: sub.grossAmount,
              platformOrderFee: sub.platformOrderFee,
              netTraderEarnings: sub.netTraderEarnings,
              collectionCentre:
                sub.snapshotCollectionCode || sub.snapshotCollectionName
                  ? {
                      code: sub.snapshotCollectionCode,
                      name: sub.snapshotCollectionName,
                      address: sub.snapshotCollectionAddress,
                    }
                  : null,
              trader: {
                id: sub.traderId,
                marketId: tr?.marketId ?? sub.traderMarketId,
                pickupTag: tr?.pickupTag ?? null,
                businessName: tr?.businessName ?? 'Unknown Trader',
                ownerName: trUser?.fullName ?? null,
                phone: trUser?.phone ?? null,
                whatsappNumber: trUser?.whatsappNumber ?? null,
                email: trUser?.email ?? null,
                marketLocation: tr?.marketLocation ?? '',
                marketCorner: tr?.marketCorner ?? '',
                businessAddress: tr?.businessAddress ?? '',
                verificationStatus: tr?.verificationStatus ?? 'PENDING_VERIFICATION',
              },
              items: subItems.map((it) => ({
                id: it.id,
                productId: it.productId,
                productName: it.productName,
                unit: it.unit,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                lineTotal: it.lineTotal,
                declaredWeightKg: it.declaredWeightKg,
                verifiedWeightKg: it.verifiedWeightKg,
              })),
            };
          }),
        };
      });

      const confirmedOrders = purchases.filter((p) => p.paymentStatus === 'CONFIRMED' || p.status === 'DELIVERY_COMPLETED');
      const totalSpentConfirmed = confirmedOrders.reduce((acc, p) => acc + Number(p.totalPayableAmount || 0), 0);
      const totalSpentAll = purchases.reduce((acc, p) => acc + Number(p.totalPayableAmount || 0), 0);

      return {
        id: cp.id,
        userId: cp.userId,
        marketId: cp.marketId,
        fullName: u?.fullName ?? 'Unknown Customer',
        email: u?.email ?? '',
        phone: u?.phone ?? null,
        whatsappNumber: u?.whatsappNumber ?? null,
        whatsappVerified: Boolean(u?.whatsappVerified),
        status: u?.status ?? 'ACTIVE',
        isActivated: cp.isActivated,
        activationPaidAt: cp.activationPaidAt,
        referralCode: cp.referralCode,
        createdAt: cp.createdAt,
        location: {
          regionName: cp.regionId ? regionMap.get(cp.regionId) ?? '' : '',
          cityName: cp.cityId ? cityMap.get(cp.cityId) ?? '' : '',
          areaName: cp.areaId ? areaMap.get(cp.areaId) ?? '' : '',
          streetAddress: cp.streetAddress ?? '',
          locationCovered: cp.locationCovered,
        },
        purchaseCount: purchases.length,
        confirmedPurchaseCount: confirmedOrders.length,
        completedPurchaseCount: purchases.filter((p) => p.status === 'DELIVERY_COMPLETED').length,
        totalSpentConfirmed: totalSpentConfirmed.toFixed(2),
        totalSpentAll: totalSpentAll.toFixed(2),
        lastPurchaseAt: purchases[0]?.createdAt ?? null,
        purchases,
      };
    });

    const filtered = !q
      ? customers
      : customers.filter((c) => {
          const customerText = [
            c.fullName,
            c.marketId,
            c.email,
            c.phone,
            c.whatsappNumber,
            c.referralCode,
            c.location.regionName,
            c.location.cityName,
            c.location.areaName,
            c.location.streetAddress,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (customerText.includes(q)) return true;

          return c.purchases.some((p) => {
            const orderText = [
              p.orderRef,
              p.status,
              p.paymentStatus,
              p.deliveryLocation.regionName,
              p.deliveryLocation.cityName,
              p.deliveryLocation.areaName,
              p.deliveryLocation.streetAddress,
              p.deliveryLocation.deliveryPointName,
              p.deliveryLocation.deliveryPointCode,
              p.proofOfDelivery?.recipientName,
              ...p.traders.flatMap((t) => [
                t.subOrderRef,
                t.trader.businessName,
                t.trader.marketId,
                t.trader.ownerName,
                t.trader.phone,
                t.trader.email,
                ...t.items.map((it) => it.productName),
              ]),
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return orderText.includes(q);
          });
        });

    const summary = {
      totalCustomers: customers.length,
      activatedCustomers: customers.filter((c) => c.isActivated).length,
      customersWithPurchases: customers.filter((c) => c.purchaseCount > 0).length,
      totalPurchases: orderRows.length,
      totalSalesValue: orderRows
        .filter((o) => o.paymentStatus === 'CONFIRMED' || o.status === 'DELIVERY_COMPLETED')
        .reduce((acc, o) => acc + Number(o.totalPayableAmount || 0), 0)
        .toFixed(2),
    };

    res.json({ customers: filtered, summary });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load customers and purchase records.');
  }
});

app.get('/api/admin/traders', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const regionId = typeof req.query.regionId === 'string' && req.query.regionId ? req.query.regionId : null;
    const cityId = typeof req.query.cityId === 'string' && req.query.cityId ? req.query.cityId : null;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const [rows, allUsers, allRegions, allCities, allAreas, allCats, allProducts, activeLives] = await Promise.all([
      loadAllTradersSafe('created_desc'),
      loadUsersForAdminSafe(),
      db.select().from(regions),
      db.select().from(cities),
      db.select().from(areas),
      db.select().from(categories),
      db.select({ traderId: products.traderId }).from(products),
      loadActiveLiveSessionsSafe(),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const regionMap = new Map(allRegions.map((r) => [r.id, r.name]));
    const cityMap = new Map(allCities.map((c) => [c.id, c.name]));
    const areaMap = new Map(allAreas.map((a) => [a.id, a.name]));
    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const pCount = new Map<string, number>();
    for (const p of allProducts) pCount.set(p.traderId, (pCount.get(p.traderId) ?? 0) + 1);
    const liveSet = new Set(activeLives.map((s) => s.traderId));

    const enriched = rows
      .filter((t) => (!regionId || t.regionId === regionId) && (!cityId || t.cityId === cityId) && (!status || t.verificationStatus === status))
      .map((t) => {
        const owner = userMap.get(t.userId);
        return {
          ...t,
          isLive: liveSet.has(t.id),
          regionName: t.regionId ? regionMap.get(t.regionId) ?? '' : '',
          cityName: t.cityId ? cityMap.get(t.cityId) ?? '' : '',
          areaName: t.areaId ? areaMap.get(t.areaId) ?? '' : '',
          categoryName: t.categoryId ? catMap.get(t.categoryId) ?? '' : '',
          productCount: pCount.get(t.id) ?? 0,
          ownerName: owner?.fullName ?? null,
          ownerEmail: owner?.email ?? null,
          ownerPhone: owner?.whatsappNumber || owner?.phone || null,
        };
      });
    res.json({ traders: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load traders.');
  }
});

app.post('/api/admin/traders/:id/review', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
      reason: z.string().max(400).optional(),
    });
    const body = schema.parse(req.body);
    const settings = await getSettings();
    const trader = await loadTraderByIdSafe(req.params.id);
    if (!trader) {
      res.status(404).json({ error: 'Trader not found.' });
      return;
    }

    const trialEndsAt =
      body.decision === 'APPROVED'
        ? new Date(Date.now() + settings.traderTrialDays * 86400000)
        : trader.trialEndsAt;

    const now = new Date();
    const nextRejectionReason = body.decision === 'REJECTED' ? body.reason ?? 'Missing verification details.' : null;
    const nextSubscriptionStatus = body.decision === 'APPROVED' ? 'TRIAL' : trader.subscriptionStatus;

    await db
      .update(traderProfiles)
      .set({
        verificationStatus: body.decision,
        rejectionReason: nextRejectionReason,
        subscriptionStatus: nextSubscriptionStatus,
        trialEndsAt,
        updatedAt: now,
      })
      .where(eq(traderProfiles.id, trader.id));

    const updated = {
      ...trader,
      verificationStatus: body.decision,
      rejectionReason: nextRejectionReason,
      subscriptionStatus: nextSubscriptionStatus,
      trialEndsAt,
      updatedAt: now,
    };

    await db.insert(notifications).values({
      userId: trader.userId,
      title: `Trader Application ${body.decision}`,
      message:
        body.decision === 'APPROVED'
          ? `Congratulations! Your store ${trader.businessName} is approved (${trader.marketId}) with a ${settings.traderTrialDays}-day free trial.`
          : `Application status: ${body.decision}. ${body.reason ?? ''}`,
      linkPath: '/trader',
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: `TRADER_${body.decision}`,
      entityType: 'trader_profiles',
      entityId: trader.marketId,
      previousValue: { verificationStatus: trader.verificationStatus },
      newValue: { verificationStatus: body.decision },
      reason: body.reason ?? null,
    });

    res.json({ trader: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to review trader.');
  }
});

// Locations CRUD
app.post('/api/admin/locations/country', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(4),
      name: z.string().min(2).max(80),
      currencyCode: z.string().min(3).max(4).default('GHS'),
      phonePrefix: z.string().min(2).max(6).default('+233'),
    });
    const body = schema.parse(req.body);
    const [created] = await db
      .insert(countries)
      .values({ ...body, code: body.code.toUpperCase(), currencyCode: body.currencyCode.toUpperCase() })
      .returning();
    res.status(201).json({ country: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create country.');
  }
});

app.post('/api/admin/locations/region', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      countryId: z.string().uuid(),
      code: z.string().min(2).max(6),
      name: z.string().min(2).max(80),
    });
    const body = schema.parse(req.body);
    const [created] = await db
      .insert(regions)
      .values({ ...body, code: body.code.toUpperCase() })
      .returning();
    res.status(201).json({ region: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create region.');
  }
});

app.post('/api/admin/locations/city', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      regionId: z.string().uuid(),
      code: z.string().min(2).max(6),
      name: z.string().min(2).max(80),
    });
    const body = schema.parse(req.body);
    const [created] = await db
      .insert(cities)
      .values({ ...body, code: body.code.toUpperCase() })
      .returning();
    res.status(201).json({ city: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create city.');
  }
});

app.post('/api/admin/locations/area', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      cityId: z.string().uuid(),
      code: z.string().min(2).max(8),
      name: z.string().min(2).max(80),
      serviceZone: z.string().min(2).max(40).default('ZONE-A'),
    });
    const body = schema.parse(req.body);
    const [created] = await db
      .insert(areas)
      .values({ ...body, code: body.code.toUpperCase() })
      .returning();
    res.status(201).json({ area: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create area.');
  }
});

// Edit Locations (region | city | area)
app.patch('/api/admin/locations/:kind/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const kind = req.params.kind;
    if (kind !== 'region' && kind !== 'city' && kind !== 'area') {
      res.status(400).json({ error: 'Location kind must be region, city, or area.' });
      return;
    }
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      code: z.string().min(2).max(12).optional(),
      active: z.boolean().optional(),
      serviceZone: z.string().min(2).max(40).optional(),
      district: z.string().max(80).optional(),
    });
    const body = schema.parse(req.body);
    let updated: Record<string, unknown> | undefined;

    if (kind === 'region') {
      const patch: Partial<typeof regions.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.code !== undefined) patch.code = body.code.toUpperCase();
      if (body.active !== undefined) patch.active = body.active;
      [updated] = await db.update(regions).set(patch).where(eq(regions.id, req.params.id)).returning();
    } else if (kind === 'city') {
      const patch: Partial<typeof cities.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.code !== undefined) patch.code = body.code.toUpperCase();
      if (body.active !== undefined) patch.active = body.active;
      [updated] = await db.update(cities).set(patch).where(eq(cities.id, req.params.id)).returning();
    } else {
      const patch: Partial<typeof areas.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.code !== undefined) patch.code = body.code.toUpperCase();
      if (body.active !== undefined) patch.active = body.active;
      if (body.serviceZone !== undefined) patch.serviceZone = body.serviceZone.trim();
      if (body.district !== undefined) patch.district = body.district.trim();
      [updated] = await db.update(areas).set(patch).where(eq(areas.id, req.params.id)).returning();
    }

    if (!updated) {
      res.status(404).json({ error: 'Location not found.' });
      return;
    }
    invalidateLocationsCache();
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: `LOCATION_${kind.toUpperCase()}_UPDATED`,
      entityType: `${kind}s`,
      entityId: req.params.id,
      newValue: body as Record<string, unknown>,
    });
    res.json({ [kind]: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update location.');
  }
});

// Head Admin Categories CRUD
app.get('/api/admin/categories', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const [catRows, pRows, tRows] = await Promise.all([
      db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
      db.select({ categoryId: products.categoryId }).from(products),
      db.select({ categoryId: traderProfiles.categoryId }).from(traderProfiles),
    ]);
    const pCount = new Map<string, number>();
    const tCount = new Map<string, number>();
    for (const p of pRows) if (p.categoryId) pCount.set(p.categoryId, (pCount.get(p.categoryId) ?? 0) + 1);
    for (const t of tRows) if (t.categoryId) tCount.set(t.categoryId, (tCount.get(t.categoryId) ?? 0) + 1);
    res.json({
      categories: catRows.map((c) => ({
        ...c,
        productCount: pCount.get(c.id) ?? 0,
        traderCount: tCount.get(c.id) ?? 0,
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load categories.');
  }
});

app.post('/api/admin/categories', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
      description: z.string().max(300).optional(),
      iconKey: z.string().max(40).default('package'),
      imageUrl: z.string().max(500).nullable().optional(),
      subcategories: z.array(z.string().min(1).max(80)).default([]),
      sortOrder: z.number().int().min(0).max(999).default(100),
      active: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const computedSlug =
      body.slug ||
      body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);
    const safeImg = body.imageUrl ? isSafeHttpOrRelativeUrl(body.imageUrl) : null;
    const [created] = await db
      .insert(categories)
      .values({
        name: body.name.trim(),
        slug: computedSlug,
        description: body.description?.trim() ?? '',
        iconKey: body.iconKey,
        imageUrl: safeImg,
        subcategories: body.subcategories.map((s) => s.trim()).filter(Boolean),
        sortOrder: body.sortOrder,
        active: body.active,
      })
      .returning();
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'CATEGORY_CREATED',
      entityType: 'categories',
      entityId: created.id,
      newValue: { name: created.name, slug: created.slug },
    });
    res.status(201).json({ category: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create category.');
  }
});

app.patch('/api/admin/categories/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100).optional(),
      description: z.string().max(300).optional(),
      iconKey: z.string().max(40).optional(),
      imageUrl: z.string().max(500).nullable().optional(),
      subcategories: z.array(z.string().min(1).max(80)).optional(),
      sortOrder: z.number().int().min(0).max(999).optional(),
      active: z.boolean().optional(),
    });
    const body = schema.parse(req.body);
    const patch: Partial<typeof categories.$inferInsert> = {};
    if (body.name !== undefined) patch.name = body.name.trim();
    if (body.description !== undefined) patch.description = body.description.trim();
    if (body.iconKey !== undefined) patch.iconKey = body.iconKey;
    if (body.imageUrl !== undefined) patch.imageUrl = body.imageUrl ? isSafeHttpOrRelativeUrl(body.imageUrl) : null;
    if (body.subcategories !== undefined) patch.subcategories = body.subcategories.map((s) => s.trim()).filter(Boolean);
    if (body.sortOrder !== undefined) patch.sortOrder = body.sortOrder;
    if (body.active !== undefined) patch.active = body.active;

    const [updated] = await db.update(categories).set(patch).where(eq(categories.id, req.params.id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'CATEGORY_UPDATED',
      entityType: 'categories',
      entityId: updated.id,
      newValue: { name: updated.name, active: updated.active, sortOrder: updated.sortOrder },
    });
    res.json({ category: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update category.');
  }
});

app.delete('/api/admin/categories/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const [pRefs, tRefs] = await Promise.all([
      db.select({ id: products.id }).from(products).where(eq(products.categoryId, req.params.id)).limit(1),
      db.select({ id: traderProfiles.id }).from(traderProfiles).where(eq(traderProfiles.categoryId, req.params.id)).limit(1),
    ]);
    if (pRefs.length > 0 || tRefs.length > 0) {
      res.status(409).json({ error: 'Cannot delete a category with linked products or traders. Deactivate it instead.' });
      return;
    }
    const [deleted] = await db.delete(categories).where(eq(categories.id, req.params.id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'CATEGORY_DELETED',
      entityType: 'categories',
      entityId: deleted.id,
      previousValue: { name: deleted.name, slug: deleted.slug },
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete category.');
  }
});

// Head Admin Products Moderation & Reports Queue
app.get('/api/admin/products', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const categoryId = typeof req.query.categoryId === 'string' && req.query.categoryId ? req.query.categoryId : null;
    const regionId = typeof req.query.regionId === 'string' && req.query.regionId ? req.query.regionId : null;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const [pRows, tRows, cRows, rRows, cityRows] = await Promise.all([
      db.select().from(products).orderBy(desc(products.createdAt)),
      loadAllTradersSafe(),
      db.select().from(categories),
      db.select().from(regions),
      db.select().from(cities),
    ]);
    const tMap = new Map(tRows.map((t) => [t.id, t]));
    const cMap = new Map(cRows.map((c) => [c.id, c.name]));
    const rMap = new Map(rRows.map((r) => [r.id, r.name]));
    const cityMap = new Map(cityRows.map((c) => [c.id, c.name]));

    const filtered = pRows
      .map((p) => {
        const trader = tMap.get(p.traderId);
        return {
          ...p,
          categoryName: p.categoryId ? cMap.get(p.categoryId) ?? '' : '',
          traderName: trader?.businessName ?? '',
          traderMarketId: trader?.marketId ?? '',
          regionId: trader?.regionId ?? null,
          regionName: trader?.regionId ? rMap.get(trader.regionId) ?? '' : '',
          cityId: trader?.cityId ?? null,
          cityName: trader?.cityId ? cityMap.get(trader.cityId) ?? '' : '',
        };
      })
      .filter((p) => {
        if (categoryId && p.categoryId !== categoryId) return false;
        if (regionId && p.regionId !== regionId) return false;
        if (status && p.moderationStatus !== status) return false;
        if (q) {
          const hay = [p.name, p.brand, p.traderName, p.categoryName, p.regionName, p.cityName].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    res.json({ products: filtered });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load products.');
  }
});

app.patch('/api/admin/products/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      moderationStatus: z.enum(['APPROVED', 'PENDING', 'REJECTED', 'REMOVED']).optional(),
      isFeatured: z.boolean().optional(),
      available: z.boolean().optional(),
      categoryId: z.string().uuid().optional(),
      subcategory: z.string().max(80).nullable().optional(),
    });
    const body = schema.parse(req.body);
    const patch: Partial<typeof products.$inferInsert> = { updatedAt: new Date() };
    if (body.moderationStatus !== undefined) patch.moderationStatus = body.moderationStatus;
    if (body.isFeatured !== undefined) patch.isFeatured = body.isFeatured;
    if (body.available !== undefined) patch.available = body.available;
    if (body.categoryId !== undefined) patch.categoryId = body.categoryId;
    if (body.subcategory !== undefined) patch.subcategory = body.subcategory;

    const [updated] = await db.update(products).set(patch).where(eq(products.id, req.params.id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'PRODUCT_MODERATED',
      entityType: 'products',
      entityId: updated.id,
      newValue: body as Record<string, unknown>,
    });
    res.json({ product: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to moderate product.');
  }
});

app.get('/api/admin/product-reports', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const [reportRows, pRows, tRows, uRows] = await Promise.all([
      db.select().from(productReports).orderBy(desc(productReports.createdAt)),
      db.select().from(products),
      loadAllTradersSafe(),
      db.select({ id: users.id, email: users.email }).from(users),
    ]);
    const pMap = new Map(pRows.map((p) => [p.id, p]));
    const tMap = new Map(tRows.map((t) => [t.id, t.businessName]));
    const uMap = new Map(uRows.map((u) => [u.id, u.email]));

    res.json({
      reports: reportRows.map((r) => {
        const prod = pMap.get(r.productId);
        return {
          ...r,
          productName: prod?.name ?? 'Unknown Product',
          traderName: prod ? tMap.get(prod.traderId) ?? '' : '',
          reporterEmail: r.reporterUserId ? uMap.get(r.reporterUserId) ?? '' : '',
        };
      }),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load product reports.');
  }
});

app.patch('/api/admin/product-reports/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      status: z.enum(['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED']),
      resolutionNotes: z.string().max(600).optional(),
    });
    const body = schema.parse(req.body);
    const [updated] = await db
      .update(productReports)
      .set({
        status: body.status,
        resolutionNotes: body.resolutionNotes?.trim() ?? null,
        resolvedByUserId: req.actor!.userId,
        updatedAt: new Date(),
      })
      .where(eq(productReports.id, req.params.id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'PRODUCT_REPORT_UPDATED',
      entityType: 'product_reports',
      entityId: updated.id,
      newValue: { status: body.status },
    });
    res.json({ report: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update product report.');
  }
});

// Facilities CRUD
app.get('/api/admin/facilities', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const [cols, dlvs] = await Promise.all([
      db.select().from(collectionCentres).orderBy(desc(collectionCentres.createdAt)),
      db.select().from(deliveryPoints).orderBy(desc(deliveryPoints.createdAt)),
    ]);
    res.json({ collectionCentres: cols, deliveryPoints: dlvs });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load facilities.');
  }
});

app.post('/api/admin/facilities/collection', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(3).max(120),
      areaId: z.string().uuid(),
      streetAddress: z.string().min(3).max(240),
      operatingHours: z.string().max(60).default('07:00 - 19:00'),
      capacityUnits: z.number().int().positive().default(500),
    });
    const body = schema.parse(req.body);
    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc) {
      res.status(400).json({ error: 'Selected area does not exist.' });
      return;
    }
    const collectionCode = await generateFacilityCode('COL', loc.country.code, loc.city.code, loc.area.code);
    const [created] = await db
      .insert(collectionCentres)
      .values({
        collectionCode,
        name: body.name.trim(),
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        streetAddress: body.streetAddress.trim(),
        operatingHours: body.operatingHours,
        coverageAreaIds: [loc.area.id],
        capacityUnits: body.capacityUnits,
        active: true,
      })
      .returning();

    invalidateLocationsCache();
    const mgrs = await db
      .select({ userId: adminAccounts.userId })
      .from(adminAccounts)
      .where(
        and(
          eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'),
          eq(adminAccounts.assignedRegionId, loc.region.id),
          eq(adminAccounts.active, true),
        ),
      );
    if (mgrs.length > 0) {
      await db.insert(notifications).values(
        mgrs.map((m) => ({
          userId: m.userId,
          title: 'New Collection Centre Added',
          message: `${created.name} (${collectionCode}) has been assigned to your region (${loc.region.name}).`,
          channel: 'IN_APP',
          linkPath: '/regional',
        })),
      );
    }

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'COLLECTION_CENTRE_CREATED',
      entityType: 'collection_centres',
      entityId: collectionCode,
      facilityCode: collectionCode,
    });
    res.status(201).json({ facility: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create collection centre.');
  }
});

app.post('/api/admin/facilities/delivery', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(3).max(120),
      areaId: z.string().uuid(),
      streetAddress: z.string().min(3).max(240),
      operatingHours: z.string().max(60).default('08:00 - 20:00'),
      capacityUnits: z.number().int().positive().default(400),
    });
    const body = schema.parse(req.body);
    const loc = await resolveLocationSnapshotNames(body.areaId);
    if (!loc) {
      res.status(400).json({ error: 'Selected area does not exist.' });
      return;
    }
    const deliveryCode = await generateFacilityCode('DLV', loc.country.code, loc.city.code, loc.area.code);
    const [created] = await db
      .insert(deliveryPoints)
      .values({
        deliveryCode,
        name: body.name.trim(),
        countryId: loc.country.id,
        regionId: loc.region.id,
        cityId: loc.city.id,
        areaId: loc.area.id,
        streetAddress: body.streetAddress.trim(),
        operatingHours: body.operatingHours,
        coverageAreaIds: [loc.area.id],
        capacityUnits: body.capacityUnits,
        active: true,
      })
      .returning();

    invalidateLocationsCache();
    const mgrs = await db
      .select({ userId: adminAccounts.userId })
      .from(adminAccounts)
      .where(
        and(
          eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'),
          eq(adminAccounts.assignedRegionId, loc.region.id),
          eq(adminAccounts.active, true),
        ),
      );
    if (mgrs.length > 0) {
      await db.insert(notifications).values(
        mgrs.map((m) => ({
          userId: m.userId,
          title: 'New Delivery Point Added',
          message: `${created.name} (${deliveryCode}) has been assigned to your region (${loc.region.name}).`,
          channel: 'IN_APP',
          linkPath: '/regional',
        })),
      );
    }

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'DELIVERY_POINT_CREATED',
      entityType: 'delivery_points',
      entityId: deliveryCode,
      facilityCode: deliveryCode,
    });
    res.status(201).json({ facility: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create delivery point.');
  }
});

// Staff Management (Creates Collection Point Admin, Delivery Point Admin, or Head Admin)
app.get('/api/admin/staff', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: adminAccounts.id,
        staffCode: adminAccounts.staffCode,
        adminRole: adminAccounts.adminRole,
        assignedFacilityType: adminAccounts.assignedFacilityType,
        assignedFacilityId: adminAccounts.assignedFacilityId,
        active: adminAccounts.active,
        lastLoginAt: adminAccounts.lastLoginAt,
        fullName: users.fullName,
        email: users.email,
      })
      .from(adminAccounts)
      .innerJoin(users, eq(adminAccounts.userId, users.id))
      .orderBy(desc(adminAccounts.createdAt));
    res.json({ staff: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load staff.');
  }
});

app.post('/api/admin/staff', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      email: z.string().email(),
      password: z.string().min(8).max(128),
      adminRole: z.enum(['MAIN_HEAD_ADMIN', 'COLLECTION_POINT_ADMIN', 'DELIVERY_POINT_ADMIN']),
      assignedFacilityId: z.string().uuid().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const email = body.email.toLowerCase().trim();

    if (
      (body.adminRole === 'COLLECTION_POINT_ADMIN' || body.adminRole === 'DELIVERY_POINT_ADMIN') &&
      !body.assignedFacilityId
    ) {
      res.status(400).json({ error: 'Facility admins must be assigned to a specific Collection or Delivery Point.' });
      return;
    }

    const exists = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (exists.length > 0) {
      res.status(409).json({ error: 'Email is already registered.' });
      return;
    }

    const passwordHash = await hashPassword(body.password);
    const [u] = await db
      .insert(users)
      .values({
        email,
        fullName: body.fullName.trim(),
        role: body.adminRole,
        status: 'ACTIVE',
        passwordHash,
      })
      .returning();

    const prefix =
      body.adminRole === 'MAIN_HEAD_ADMIN'
        ? 'STF-HEAD'
        : body.adminRole === 'COLLECTION_POINT_ADMIN'
          ? 'STF-COL'
          : 'STF-DLV';
    const staffCode = await generateRef(prefix);

    const [created] = await db
      .insert(adminAccounts)
      .values({
        userId: u.id,
        staffCode,
        adminRole: body.adminRole,
        assignedFacilityType:
          body.adminRole === 'COLLECTION_POINT_ADMIN'
            ? 'COLLECTION_CENTRE'
            : body.adminRole === 'DELIVERY_POINT_ADMIN'
              ? 'DELIVERY_POINT'
              : null,
        assignedFacilityId: body.adminRole === 'MAIN_HEAD_ADMIN' ? null : body.assignedFacilityId ?? null,
        active: true,
      })
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'STAFF_ACCOUNT_CREATED',
      entityType: 'admin_accounts',
      entityId: staffCode,
      newValue: { email, adminRole: body.adminRole, assignedFacilityId: body.assignedFacilityId ?? null },
    });

    res.status(201).json({ staff: { ...created, fullName: u.fullName, email: u.email } });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create staff account.');
  }
});

// Fleet Management Centre
app.get('/api/admin/fleet', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const [allVehicles, allDrivers, allBatches, allJobs, recentGps] = await Promise.all([
      db.select().from(vehicles).orderBy(desc(vehicles.createdAt)),
      db.select().from(drivers).orderBy(desc(drivers.createdAt)),
      db.select().from(dispatchBatches).orderBy(desc(dispatchBatches.createdAt)),
      db.select().from(deliveryJobs).orderBy(desc(deliveryJobs.createdAt)).limit(50),
      db.select().from(gpsEvents).orderBy(desc(gpsEvents.recordedAt)).limit(25),
    ]);
    res.json({
      vehicles: allVehicles,
      drivers: allDrivers,
      batches: allBatches,
      jobs: allJobs,
      gpsEvents: recentGps,
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load fleet data.');
  }
});

app.post('/api/admin/fleet/vehicle', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      plateNumber: z.string().min(3).max(20),
      vehicleType: z.enum(['MOTORCYCLE', 'CAR', 'PICKUP', 'VAN']),
      carryingCapacityPackages: z.number().int().positive().default(15),
      weightCapacityKg: z.number().positive().default(40),
      assignedZone: z.string().min(2).max(40).default('ACC-CENTRAL'),
    });
    const body = schema.parse(req.body);
    const vehicleCode = await generateRef('FLT');
    const [created] = await db
      .insert(vehicles)
      .values({
        vehicleCode,
        plateNumber: body.plateNumber.trim().toUpperCase(),
        vehicleType: body.vehicleType,
        carryingCapacityPackages: body.carryingCapacityPackages,
        weightCapacityKg: body.weightCapacityKg.toFixed(2),
        assignedZone: body.assignedZone,
      })
      .returning();
    res.status(201).json({ vehicle: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to register vehicle.');
  }
});

app.post('/api/admin/fleet/driver', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().min(7).max(25),
      licenceNumber: z.string().min(3).max(40),
      assignedVehicleId: z.string().uuid().optional().nullable(),
      assignedZone: z.string().min(2).max(40).default('ACC-CENTRAL'),
    });
    const body = schema.parse(req.body);
    const staffCode = await generateRef('RDR');
    const [created] = await db
      .insert(drivers)
      .values({
        staffCode,
        fullName: body.fullName.trim(),
        phone: body.phone.trim(),
        licenceNumber: body.licenceNumber.trim().toUpperCase(),
        assignedVehicleId: body.assignedVehicleId ?? null,
        assignedZone: body.assignedZone,
      })
      .returning();
    res.status(201).json({ driver: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to register driver.');
  }
});

// Real GPS Telemetry Ingestion Endpoint (consent required — never generates fake pins)
app.post('/api/fleet/gps-events', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      vehicleId: z.string().uuid(),
      driverId: z.string().uuid().optional(),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      speedKmh: z.number().min(0).optional(),
      consentVerified: z.literal(true),
    });
    const body = schema.parse(req.body);
    const [event] = await db.insert(gpsEvents).values(body).returning();
    res.status(201).json({ event });
  } catch (err) {
    handleRouteError(res, err, 'Failed to record GPS ping.');
  }
});

// Platform Settings, Pricing Rules, Disputes, Audit Events
app.get('/api/admin/settings', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    res.json({ settings: await getSettings() });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load settings.');
  }
});

app.put('/api/admin/settings', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      brandName: z.string().min(2).max(60).optional(),
      tagline: z.string().max(120).optional(),
      customerActivationFee: z.number().min(0).optional(),
      traderSubscriptionFee: z.number().min(0).optional(),
      traderDailyRate: z.number().min(0).max(10000).optional(),
      traderBillingMode: z.enum(['DAILY', 'WEEKLY']).optional(),
      traderWeeklyRate: z.number().min(0).max(50000).optional(),
      dailyStreamingHours: z.number().int().min(1).max(24).optional(),
      traderTrialDays: z.number().int().min(0).max(90).optional(),
      traderOrderFee: z.number().min(0).optional(),
      khayaAssistanceFee: z.number().min(0).max(500).optional(),
      productsHandlingFee: z.number().min(0).max(500).optional(),
      billingDayOfMonth: z.number().int().min(1).max(31).optional(),
      gracePeriodDays: z.number().int().min(0).max(30).optional(),
      customerReferralReward: z.number().min(0).optional(),
      traderReferralReward: z.number().min(0).optional(),
      maxLiveSpeakers: z.number().int().min(1).max(12).optional(),
      maxLiveParticipants: z.number().int().min(10).max(10000).optional(),
      standardMaxWaitMinutes: z.number().int().min(15).max(720).optional(),
      standardMinLoadPct: z.number().int().min(10).max(100).optional(),
      weightDiscrepancyTolerancePct: z.number().min(0).max(50).optional(),
      premiumLiveEnabled: z.boolean().optional(),
      premiumTraderDailyRate: z.number().min(0).max(10000).optional(),
      premiumStreamingHours: z.number().int().min(1).max(24).optional(),
      premiumSubscriptionDays: z.number().int().min(1).max(365).optional(),
      standardVoiceMaxParticipants: z.number().int().min(1).max(5).optional(),
      premiumVoiceMaxParticipants: z.number().int().min(1).max(20).optional(),
      premiumMaxConcurrentSpeakers: z.number().int().min(1).max(10).optional(),
      standardVoiceMonthlyMinutes: z.number().int().min(15).max(10000).optional(),
      premiumVoiceMonthlyMinutes: z.number().int().min(30).max(50000).optional(),
      voiceIdleGraceSeconds: z.number().int().min(30).max(600).optional(),
      livekitRatePerParticipantMinUsd: z.number().min(0).max(1).optional(),
      cloudflareStreamRatePer1kMinUsd: z.number().min(0).max(100).optional(),
      cloudflareStorageRatePer1kMinUsd: z.number().min(0).max(100).optional(),
      usdToGhsRate: z.number().min(0.1).max(1000).optional(),
      smsOtpEnabled: z.boolean().optional(),
      whatsappOtpEnabled: z.boolean().optional(),
      customerActivationFeeEnabled: z.boolean().optional(),
    });
    const body = schema.parse(req.body);
    const current = await getSettings();

    const [updated] = await db
      .update(platformSettings)
      .set({
        ...(body.brandName !== undefined ? { brandName: body.brandName } : {}),
        ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
        ...(body.customerActivationFee !== undefined ? { customerActivationFee: body.customerActivationFee.toFixed(2) } : {}),
        ...(body.traderSubscriptionFee !== undefined ? { traderSubscriptionFee: body.traderSubscriptionFee.toFixed(2) } : {}),
        ...(body.traderDailyRate !== undefined ? { traderDailyRate: body.traderDailyRate.toFixed(2) } : {}),
        ...(body.traderBillingMode !== undefined ? { traderBillingMode: body.traderBillingMode } : {}),
        ...(body.traderWeeklyRate !== undefined ? { traderWeeklyRate: body.traderWeeklyRate.toFixed(2) } : {}),
        ...(body.dailyStreamingHours !== undefined ? { dailyStreamingHours: body.dailyStreamingHours } : {}),
        ...(body.traderTrialDays !== undefined ? { traderTrialDays: body.traderTrialDays } : {}),
        ...(body.traderOrderFee !== undefined ? { traderOrderFee: body.traderOrderFee.toFixed(2) } : {}),
        ...(body.khayaAssistanceFee !== undefined ? { khayaAssistanceFee: body.khayaAssistanceFee.toFixed(2) } : {}),
        ...(body.productsHandlingFee !== undefined ? { productsHandlingFee: body.productsHandlingFee.toFixed(2) } : {}),
        ...(body.billingDayOfMonth !== undefined ? { billingDayOfMonth: body.billingDayOfMonth } : {}),
        ...(body.gracePeriodDays !== undefined ? { gracePeriodDays: body.gracePeriodDays } : {}),
        ...(body.customerReferralReward !== undefined ? { customerReferralReward: body.customerReferralReward.toFixed(2) } : {}),
        ...(body.traderReferralReward !== undefined ? { traderReferralReward: body.traderReferralReward.toFixed(2) } : {}),
        ...(body.maxLiveSpeakers !== undefined ? { maxLiveSpeakers: body.maxLiveSpeakers } : {}),
        ...(body.maxLiveParticipants !== undefined ? { maxLiveParticipants: body.maxLiveParticipants } : {}),
        ...(body.standardMaxWaitMinutes !== undefined ? { standardMaxWaitMinutes: body.standardMaxWaitMinutes } : {}),
        ...(body.standardMinLoadPct !== undefined ? { standardMinLoadPct: body.standardMinLoadPct } : {}),
        ...(body.weightDiscrepancyTolerancePct !== undefined ? { weightDiscrepancyTolerancePct: body.weightDiscrepancyTolerancePct.toFixed(2) } : {}),
        ...(body.premiumLiveEnabled !== undefined ? { premiumLiveEnabled: body.premiumLiveEnabled } : {}),
        ...(body.premiumTraderDailyRate !== undefined ? { premiumTraderDailyRate: body.premiumTraderDailyRate.toFixed(2) } : {}),
        ...(body.premiumStreamingHours !== undefined ? { premiumStreamingHours: body.premiumStreamingHours } : {}),
        ...(body.premiumSubscriptionDays !== undefined ? { premiumSubscriptionDays: body.premiumSubscriptionDays } : {}),
        ...(body.standardVoiceMaxParticipants !== undefined ? { standardVoiceMaxParticipants: body.standardVoiceMaxParticipants } : {}),
        ...(body.premiumVoiceMaxParticipants !== undefined ? { premiumVoiceMaxParticipants: body.premiumVoiceMaxParticipants } : {}),
        ...(body.premiumMaxConcurrentSpeakers !== undefined ? { premiumMaxConcurrentSpeakers: body.premiumMaxConcurrentSpeakers } : {}),
        ...(body.standardVoiceMonthlyMinutes !== undefined ? { standardVoiceMonthlyMinutes: body.standardVoiceMonthlyMinutes } : {}),
        ...(body.premiumVoiceMonthlyMinutes !== undefined ? { premiumVoiceMonthlyMinutes: body.premiumVoiceMonthlyMinutes } : {}),
        ...(body.voiceIdleGraceSeconds !== undefined ? { voiceIdleGraceSeconds: body.voiceIdleGraceSeconds } : {}),
        ...(body.livekitRatePerParticipantMinUsd !== undefined ? { livekitRatePerParticipantMinUsd: body.livekitRatePerParticipantMinUsd.toFixed(5) } : {}),
        ...(body.cloudflareStreamRatePer1kMinUsd !== undefined ? { cloudflareStreamRatePer1kMinUsd: body.cloudflareStreamRatePer1kMinUsd.toFixed(4) } : {}),
        ...(body.cloudflareStorageRatePer1kMinUsd !== undefined ? { cloudflareStorageRatePer1kMinUsd: body.cloudflareStorageRatePer1kMinUsd.toFixed(4) } : {}),
        ...(body.usdToGhsRate !== undefined ? { usdToGhsRate: body.usdToGhsRate.toFixed(4) } : {}),
        ...(body.smsOtpEnabled !== undefined ? { smsOtpEnabled: body.smsOtpEnabled } : {}),
        ...(body.whatsappOtpEnabled !== undefined ? { whatsappOtpEnabled: body.whatsappOtpEnabled } : {}),
        ...(body.customerActivationFeeEnabled !== undefined ? { customerActivationFeeEnabled: body.customerActivationFeeEnabled } : {}),
        updatedAt: new Date(),
      })
      .where(eq(platformSettings.id, 1))
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'PLATFORM_SETTINGS_UPDATED',
      entityType: 'platform_settings',
      entityId: '1',
      previousValue: {
        brandName: current.brandName,
        traderSubscriptionFee: current.traderSubscriptionFee,
        traderDailyRate: current.traderDailyRate,
        traderBillingMode: current.traderBillingMode,
        traderWeeklyRate: current.traderWeeklyRate,
        dailyStreamingHours: current.dailyStreamingHours,
        traderOrderFee: current.traderOrderFee,
        khayaAssistanceFee: current.khayaAssistanceFee,
        productsHandlingFee: current.productsHandlingFee,
        smsOtpEnabled: current.smsOtpEnabled,
        whatsappOtpEnabled: current.whatsappOtpEnabled,
        customerActivationFeeEnabled: current.customerActivationFeeEnabled,
      },
      newValue: body as Record<string, unknown>,
    });

    res.json({ settings: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update settings.');
  }
});

// ── Collection Point Manager: Lookup & Confirm Trader Monthly Cash Subscription ──
app.get('/api/ops/collection/lookup-trader', requireRoles('COLLECTION_POINT_ADMIN'), async (req, res) => {
  try {
    const q = String(req.query['q'] ?? '').trim();
    if (q.length < 2) {
      res.json({ matches: [] });
      return;
    }
    const settings = await getSettings();
    const pattern = `%${q}%`;
    const rows = await db
      .select()
      .from(traderProfiles)
      .where(or(ilike(traderProfiles.marketId, pattern), ilike(traderProfiles.businessName, pattern)))
      .limit(10);
    res.json({
      matches: rows.map((t) => ({
        traderId: t.id,
        userId: t.userId,
        marketId: t.marketId,
        businessName: t.businessName,
        verificationStatus: t.verificationStatus,
        subscriptionStatus: t.subscriptionStatus,
        subscriptionState: computeTraderSubscriptionState(t, settings),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to lookup trader.');
  }
});

app.post('/api/ops/collection/confirm-trader-subscription', requireRoles('COLLECTION_POINT_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      traderMarketId: z.string().min(4),
      days: z.number().int().min(1).max(84).optional(),
      weeks: z.number().int().min(1).max(12).optional(),
      amount: z.number().finite().positive().max(50000),
      receiptRef: z.string().min(2).max(80),
      notes: z.string().max(300).optional(),
    });
    const body = schema.parse(req.body);
    const admin = req.actor!.adminAccount!;
    const [facility] = admin.assignedFacilityId
      ? await db.select().from(collectionCentres).where(eq(collectionCentres.id, admin.assignedFacilityId)).limit(1)
      : [];
    const settings = await getSettings();
    const billingMode = getEffectiveBillingMode(settings);
    const isWeekly = billingMode === 'WEEKLY';
    const dailyRate = getEffectiveDailyRate(settings);
    const weeklyRate = getEffectiveWeeklyRate(settings);
    const dailyHours = getEffectiveDailyStreamingHours(settings);
    const weeks = isWeekly
      ? body.weeks ?? (body.days ? Math.max(1, Math.min(12, Math.round(body.days / 7))) : 1)
      : 0;
    const days = isWeekly ? weeks * 7 : Math.min(30, body.days ?? 1);
    const expectedFee = isWeekly
      ? Math.round(weeklyRate * weeks * 100) / 100
      : Math.round(dailyRate * days * 100) / 100;
    if (Math.round(body.amount * 100) < Math.round(expectedFee * 100)) {
      res.status(400).json({
        error: isWeekly
          ? `Cash amount must cover ${weeks} week${weeks === 1 ? '' : 's'} at ${settings.currencySymbol} ${weeklyRate.toFixed(2)}/week (${settings.currencySymbol} ${expectedFee.toFixed(2)} total).`
          : `Cash amount must cover ${days} day${days === 1 ? '' : 's'} at ${settings.currencySymbol} ${dailyRate.toFixed(2)}/day (${settings.currencySymbol} ${expectedFee.toFixed(2)} total).`,
      });
      return;
    }

    const [trader] = await db
      .select()
      .from(traderProfiles)
      .where(eq(traderProfiles.marketId, body.traderMarketId.trim().toUpperCase()))
      .limit(1);
    if (!trader) {
      res.status(404).json({ error: 'Trader Market ID not found.' });
      return;
    }

    const paymentRef = await generateRef('TSC');
    const periodLabel = isWeekly
      ? `${weeks} week(s) (${days} days) weekly subscription`
      : `${days} day(s) daily pay-as-you-go pass`;
    const [payment] = await db
      .insert(payments)
      .values({
        paymentRef,
        idempotencyKey: `tsc-${trader.id}-${body.receiptRef.trim()}`,
        userId: trader.userId,
        purpose: 'TRADER_SUBSCRIPTION',
        provider: 'COLLECTION_POINT_CASH',
        providerTransactionId: body.receiptRef.trim(),
        amount: body.amount.toFixed(2),
        currencyCode: settings.currencyCode,
        status: 'AWAITING_HEAD_ADMIN_APPROVAL',
        rawStatusNote: `${periodLabel} (${dailyHours}h/day live limit) cash confirmed at ${facility?.collectionCode ?? 'Collection Centre'} (Receipt: ${body.receiptRef.trim()}). ${body.notes?.trim() ?? ''}`.trim(),
      })
      .returning();

    await db
      .update(traderProfiles)
      .set({ subscriptionStatus: 'PAYMENT_PENDING', updatedAt: new Date() })
      .where(eq(traderProfiles.id, trader.id));

    await db.insert(notifications).values({
      userId: trader.userId,
      title: isWeekly ? 'Weekly Subscription Cash Logged' : 'Daily Pass Cash Logged',
      message: `Collection Point confirmed ${settings.currencySymbol}${body.amount.toFixed(2)} for ${periodLabel} (Receipt: ${body.receiptRef.trim()}). Awaiting final Head Admin approval to unlock your account.`,
      linkPath: '/trader?tab=subscription',
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'COLLECTION_POINT_ADMIN',
      facilityCode: facility?.collectionCode ?? null,
      action: isWeekly ? 'TRADER_WEEKLY_SUB_CASH_CONFIRMED' : 'TRADER_DAILY_PASS_CASH_CONFIRMED',
      entityType: 'payments',
      entityId: paymentRef,
      newValue: {
        traderMarketId: trader.marketId,
        businessName: trader.businessName,
        billingMode,
        ...(isWeekly ? { weeks, weeklyRate: weeklyRate.toFixed(2) } : {}),
        days,
        dailyRate: dailyRate.toFixed(2),
        amount: body.amount.toFixed(2),
        receiptRef: body.receiptRef.trim(),
      },
      reason: body.notes?.trim() || `Collection point ${isWeekly ? 'weekly subscription' : 'daily pass'} cash confirmation awaiting Head Admin approval`,
    });

    res.status(201).json({ payment });
  } catch (err) {
    handleRouteError(res, err, 'Failed to confirm trader subscription cash payment.');
  }
});

// ── Head Admin: Trader Subscription Approvals (automatically lifts block!) ───
app.get('/api/admin/trader-subscriptions', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const settings = await getSettings();
    const [subPayments, allTraders, allUsers] = await Promise.all([
      db.select().from(payments).where(eq(payments.purpose, 'TRADER_SUBSCRIPTION')).orderBy(desc(payments.createdAt)).limit(150),
      loadAllTradersSafe(),
      db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users),
    ]);
    const traderByUser = new Map(allTraders.map((t) => [t.userId, t]));
    const userById = new Map(allUsers.map((u) => [u.id, u]));

    res.json({
      billingConfig: {
        traderBillingMode: getEffectiveBillingMode(settings),
        traderDailyRate: getEffectiveDailyRate(settings).toFixed(2),
        traderWeeklyRate: getEffectiveWeeklyRate(settings).toFixed(2),
        dailyStreamingHours: getEffectiveDailyStreamingHours(settings),
        currencySymbol: settings.currencySymbol,
      },
      subscriptions: subPayments.map((p) => {
        const t = traderByUser.get(p.userId);
        const u = userById.get(p.userId);
        return {
          ...p,
          traderId: t?.id ?? null,
          traderMarketId: t?.marketId ?? null,
          traderBusinessName: t?.businessName ?? u?.fullName ?? 'Trader',
          traderEmail: u?.email ?? null,
          subscriptionState: t ? computeTraderSubscriptionState(t, settings) : null,
        };
      }),
      traders: allTraders.map((t) => ({
        ...t,
        subscriptionState: computeTraderSubscriptionState(t, settings),
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load trader subscriptions.');
  }
});

app.post('/api/admin/trader-subscriptions/:paymentId/approve', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      decision: z.enum(['APPROVE', 'REJECT']).default('APPROVE'),
      reason: z.string().max(300).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const settings = await getSettings();

    const result = await db.transaction(async (tx) => {
      const [pay] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, req.params.paymentId), eq(payments.purpose, 'TRADER_SUBSCRIPTION')))
        .for('update')
        .limit(1);
      if (!pay) throw Object.assign(new Error('Subscription payment not found.'), { statusCode: 404 });
      if (pay.status === 'CONFIRMED') throw Object.assign(new Error('Subscription payment already approved.'), { statusCode: 409 });

      const [trader] = await tx
        .select()
        .from(traderProfiles)
        .where(eq(traderProfiles.userId, pay.userId))
        .limit(1);
      if (!trader) throw Object.assign(new Error('Trader profile not found.'), { statusCode: 404 });

      if (body.decision === 'REJECT') {
        await tx
          .update(payments)
          .set({
            status: 'REJECTED',
            rawStatusNote: `${pay.rawStatusNote || ''} | Rejected by Head Admin: ${body.reason || 'Unverified receipt.'}`,
            updatedAt: new Date(),
          })
          .where(eq(payments.id, pay.id));
        await tx.insert(notifications).values({
          userId: trader.userId,
          title: 'Subscription Confirmation Rejected',
          message: `Payment ${pay.paymentRef} was not approved. Reason: ${body.reason || 'Unverified receipt.'}`,
          linkPath: '/trader',
        });
        return { decision: 'REJECT' as const, paymentRef: pay.paymentRef, traderMarketId: trader.marketId, renewsAt: null };
      }

      await tx
        .update(payments)
        .set({
          status: 'CONFIRMED',
          rawStatusNote: `${pay.rawStatusNote || ''} | Approved by Head Admin (${req.actor!.email}). Block lifted.`,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pay.id));

      const dailyRate = getEffectiveDailyRate(settings);
      const parsedDaysMatch = pay.rawStatusNote?.match(/^(\d+)\s+day\(s\)/i);
      const daysCount = parsedDaysMatch
        ? Math.min(30, Math.max(1, Number(parsedDaysMatch[1])))
        : dailyRate > 0
          ? Math.min(30, Math.max(1, Math.round(Number(pay.amount) / dailyRate)))
          : 1;

      const updatedTrader = await activateTraderSubscriptionCycle({
        executor: tx,
        traderId: trader.id,
        settings,
        amount: pay.amount,
        paymentRef: pay.paymentRef,
        methodLabel: pay.provider,
        daysCount,
        actingUserId: req.actor!.userId,
        actingRole: 'MAIN_HEAD_ADMIN',
        skipAudit: true,
      });

      return {
        decision: 'APPROVE' as const,
        paymentRef: pay.paymentRef,
        traderMarketId: trader.marketId,
        renewsAt: updatedTrader?.subscriptionRenewsAt?.toISOString() ?? null,
      };
    });

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: result.decision === 'APPROVE' ? 'TRADER_SUB_APPROVED_UNLOCKED' : 'TRADER_SUB_REJECTED',
      entityType: 'payments',
      entityId: result.paymentRef,
      newValue: { traderMarketId: result.traderMarketId, renewsAt: result.renewsAt, decision: result.decision },
      reason: body.reason ?? null,
    });

    res.json({ ok: true, result });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status) {
      res.status(status).json({ error: (err as Error).message });
      return;
    }
    handleRouteError(res, err, 'Failed to process trader subscription approval.');
  }
});

// ── Head Admin: Live Sponsor Ads CRUD (Landing Page Live Sponsor Banner) ─────
app.get('/api/admin/sponsor-ads', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const ads = await loadSponsorAds(false);
    res.json({ sponsorAds: ads });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load sponsor ads.');
  }
});

app.post('/api/admin/sponsor-ads', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      sponsorName: z.string().min(2).max(80),
      title: z.string().min(3).max(120),
      subtitle: z.string().max(260).default(''),
      badgeLabel: z.string().max(40).default('Live Sponsor'),
      imageUrl: z.string().max(500).optional(),
      ctaLabel: z.string().max(40).default('Explore Sponsor'),
      targetUrl: z.string().max(500).optional(),
      liveSessionId: z.string().uuid().optional().nullable(),
      isLive: z.boolean().default(true),
      active: z.boolean().default(true),
      priority: z.number().int().min(0).max(100).default(10),
    });
    const body = schema.parse(req.body);
    const id = `AD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const safeImage = isSafeHttpOrRelativeUrl(body.imageUrl);
    const safeTarget = isSafeHttpOrRelativeUrl(body.targetUrl);

    const payload = {
      sponsorName: body.sponsorName.trim(),
      title: body.title.trim(),
      subtitle: body.subtitle.trim(),
      badgeLabel: body.badgeLabel.trim() || 'Live Sponsor',
      imageUrl: safeImage,
      ctaLabel: body.ctaLabel.trim() || 'Explore Sponsor',
      targetUrl: safeTarget,
      liveSessionId: body.liveSessionId || null,
      isLive: body.isLive,
      active: body.active,
      priority: body.priority,
    };

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'SPONSOR_AD_CREATED',
      entityType: 'sponsor_ad',
      entityId: id,
      newValue: payload,
    });

    res.status(201).json({ ad: { id, ...payload, updatedAt: new Date().toISOString() } });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create sponsor ad.');
  }
});

app.patch('/api/admin/sponsor-ads/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const existing = (await loadSponsorAds(false)).find((a) => a.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Sponsor ad not found.' });
      return;
    }
    const schema = z.object({
      sponsorName: z.string().min(2).max(80).optional(),
      title: z.string().min(3).max(120).optional(),
      subtitle: z.string().max(260).optional(),
      badgeLabel: z.string().max(40).optional(),
      imageUrl: z.string().max(500).nullable().optional(),
      ctaLabel: z.string().max(40).optional(),
      targetUrl: z.string().max(500).nullable().optional(),
      isLive: z.boolean().optional(),
      active: z.boolean().optional(),
      priority: z.number().int().min(0).max(100).optional(),
    });
    const body = schema.parse(req.body);
    const updated = {
      sponsorName: body.sponsorName?.trim() ?? existing.sponsorName,
      title: body.title?.trim() ?? existing.title,
      subtitle: body.subtitle?.trim() ?? existing.subtitle,
      badgeLabel: body.badgeLabel?.trim() ?? existing.badgeLabel,
      imageUrl: body.imageUrl === undefined ? existing.imageUrl : isSafeHttpOrRelativeUrl(body.imageUrl),
      ctaLabel: body.ctaLabel?.trim() ?? existing.ctaLabel,
      targetUrl: body.targetUrl === undefined ? existing.targetUrl : isSafeHttpOrRelativeUrl(body.targetUrl),
      liveSessionId: existing.liveSessionId,
      isLive: body.isLive ?? existing.isLive,
      active: body.active ?? existing.active,
      priority: body.priority ?? existing.priority,
    };

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'SPONSOR_AD_UPDATED',
      entityType: 'sponsor_ad',
      entityId: existing.id,
      previousValue: existing as unknown as Record<string, unknown>,
      newValue: updated,
    });

    res.json({ ad: { id: existing.id, ...updated, updatedAt: new Date().toISOString() } });
  } catch (err) {
    handleRouteError(res, err, 'Failed to update sponsor ad.');
  }
});

app.delete('/api/admin/sponsor-ads/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'SPONSOR_AD_DELETED',
      entityType: 'sponsor_ad',
      entityId: req.params.id,
      newValue: { deleted: true },
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Failed to delete sponsor ad.');
  }
});

app.get('/api/admin/disputes', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const rows = await db.select().from(disputes).orderBy(desc(disputes.createdAt));
    res.json({ disputes: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load disputes.');
  }
});

app.post('/api/admin/disputes/:id/resolve', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      status: z.enum(['UNDER_REVIEW', 'RESOLVED_REFUND', 'RESOLVED_RELEASE', 'DISMISSED']),
      resolutionNotes: z.string().min(4).max(600),
    });
    const body = schema.parse(req.body);
    const [updated] = await db
      .update(disputes)
      .set({
        status: body.status,
        resolutionNotes: body.resolutionNotes.trim(),
        resolvedByUserId: req.actor!.userId,
        updatedAt: new Date(),
      })
      .where(eq(disputes.id, req.params.id))
      .returning();

    await logAuditEvent({
      actorUserId: req.actor!.userId,
      actorEmail: req.actor!.email,
      actorRole: 'MAIN_HEAD_ADMIN',
      action: 'DISPUTE_RESOLVED',
      entityType: 'disputes',
      entityId: updated?.disputeRef ?? req.params.id,
      newValue: { status: body.status },
      reason: body.resolutionNotes.trim(),
    });
    res.json({ dispute: updated });
  } catch (err) {
    handleRouteError(res, err, 'Failed to resolve dispute.');
  }
});

app.get('/api/admin/audit-events', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const rows = await db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(100);
    res.json({ events: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load audit events.');
  }
});

app.post('/api/admin/pricing-rules', requireRoles('MAIN_HEAD_ADMIN'), async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().min(3).max(120),
      countryId: z.string().uuid(),
      deliveryMethod: z.enum(['DELIVERY_POINT', 'HOME_DELIVERY']),
      serviceLevel: z.enum(['STANDARD', 'PREMIUM']),
      baseFee: z.number().min(0),
      perKgFee: z.number().min(0).default(1.5),
      promoFreeActive: z.boolean().default(false),
    });
    const body = schema.parse(req.body);
    const [created] = await db
      .insert(deliveryPricingRules)
      .values({
        ...body,
        baseFee: body.baseFee.toFixed(2),
        perKgFee: body.perKgFee.toFixed(2),
      })
      .returning();
    res.status(201).json({ rule: created });
  } catch (err) {
    handleRouteError(res, err, 'Failed to create pricing rule.');
  }
});

app.get('/api/admin/pricing-rules', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
  try {
    const rows = await db.select().from(deliveryPricingRules).orderBy(desc(deliveryPricingRules.createdAt));
    res.json({ rules: rows });
  } catch (err) {
    handleRouteError(res, err, 'Failed to load pricing rules.');
  }
});

// ── HTTP Server + WebSocket + Vite Dev Middleware ────────────────────────────
const server = http.createServer(app);
attachLiveWebSocketServer(server);

async function ensureHeadAdminFromEnv(): Promise<void> {
  const email = (process.env['HEAD_ADMIN_EMAIL'] || '').toLowerCase().trim();
  const password = process.env['HEAD_ADMIN_PASSWORD'] || '';
  const fullName = (process.env['HEAD_ADMIN_NAME'] || 'Main Head Admin').trim() || 'Main Head Admin';
  if (!email || !password) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.warn('Head Admin env bootstrap skipped: HEAD_ADMIN_EMAIL is not a valid email.');
    return;
  }
  if (password.length < 8) {
    console.warn('Head Admin env bootstrap skipped: HEAD_ADMIN_PASSWORD must be at least 8 characters.');
    return;
  }

  const existingHead = await db
    .select({ id: adminAccounts.id })
    .from(adminAccounts)
    .where(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'))
    .limit(1);
  if (existingHead.length > 0) return;

  const existingUser = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existingUser.length > 0) {
    console.warn('Head Admin env bootstrap skipped: an account with HEAD_ADMIN_EMAIL already exists.');
    return;
  }

  await seedStarterMarketplaceData();
  const passwordHash = await hashPassword(password);
  const staffCode = await generateRef('STF-HEAD');

  const createdUser = await db.transaction(async (tx) => {
    const [u] = await tx
      .insert(users)
      .values({
        email,
        fullName,
        role: 'MAIN_HEAD_ADMIN',
        status: 'ACTIVE',
        passwordHash,
      })
      .returning();

    await tx.insert(adminAccounts).values({
      userId: u.id,
      staffCode,
      adminRole: 'MAIN_HEAD_ADMIN',
      active: true,
    });
    return u;
  });

  await logAuditEvent({
    actorUserId: createdUser.id,
    actorEmail: createdUser.email,
    actorRole: 'MAIN_HEAD_ADMIN',
    action: 'HEAD_ADMIN_BOOTSTRAPPED_ENV',
    entityType: 'admin_accounts',
    entityId: staffCode,
    reason: 'One-time Main Head Admin bootstrap from environment secrets',
  });
  console.log(`Initial Main Head Admin created (${staffCode}).`);
}

registerRegionalCashRoutes(app, {
  getCustomerWalletBalance,
  getSettings,
  generateRef,
  handleRouteError,
  invalidateLocationsCache,
});

registerGhanaGpsRoutes(app, {
  generateRef,
  handleRouteError,
});

async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Dwadie Live Marketplace server listening on http://0.0.0.0:${PORT}`);
    // On fresh or restarting databases, strictly run:
    // 1) schema bootstrap (all 44 tables), 2) starter Ghana catalog seed,
    // 3) optional Head Admin env bootstrap, 4) locations cache warm-up.
    const bootDelays = [5000, 15000, 30000, 60000];
    const bootstrapDatabase = async (attempt = 0): Promise<void> => {
      try {
        const schemaOk = await ensureRuntimeSchema({ force: attempt > 0 });
        if (!schemaOk) {
          throw new Error('Schema bootstrap did not complete');
        }
        await seedStarterMarketplaceData();
        invalidateLocationsCache();
        invalidateMarketplaceCache();
        await ensureHeadAdminFromEnv();
        await loadLocationsTreeWithRetry();
        console.log('Database bootstrap & marketplace catalog ready.');
      } catch (err) {
        const code = extractSafeDbErrorCode(err);
        const delay = bootDelays[Math.min(attempt, bootDelays.length - 1)];
        console.warn(`Database bootstrap deferred (attempt=${attempt + 1}, code=${code}); retrying in ${delay / 1000}s`);
        setTimeout(() => {
          void bootstrapDatabase(attempt + 1);
        }, delay);
      }
    };
    void bootstrapDatabase(0);

    // Reap only disconnected/dropped voice sessions past the configured idle grace period
    // (never disconnects active or merely silent conversations!).
    setInterval(async () => {
      try {
        const settings = await getSettings();
        const graceSeconds = Math.max(30, Number(settings.voiceIdleGraceSeconds ?? 90));
        const cutoff = new Date(Date.now() - graceSeconds * 1000);
        const stale = await db
          .select()
          .from(voiceSessions)
          .where(
            and(
              eq(voiceSessions.status, 'RECONNECTING'),
              sql`${voiceSessions.lastHeartbeatAt} < ${cutoff}`,
            ),
          )
          .limit(20);
        for (const vs of stale) {
          await finalizeVoiceSessionRecord({
            voiceSession: vs,
            reason: 'IDLE_TIMEOUT',
            settings,
          });
          broadcastToRoom(vs.sessionId, 'voice:session_ended', {
            voiceSessionId: vs.id,
            customerUserId: vs.customerUserId,
            reason: 'IDLE_TIMEOUT',
            politeMessage: 'Your voice connection timed out after losing signal. You can request to speak again anytime.',
          });
        }
      } catch (err) {
        console.warn('Voice idle reaper skipped:', extractSafeDbErrorCode(err));
      }
    }, 30_000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
