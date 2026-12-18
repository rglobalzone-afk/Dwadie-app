import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  collectionCentres,
  deliveryPoints,
  deliveryPricingRules,
  areas,
  cities,
  regions,
  countries,
} from '../db/schema.ts';

// ── Payment Provider Abstraction (Paystack Ghana MoMo & Card — Never fakes settled charges) ──
export type PaystackChannel = 'mobile_money' | 'card';

export interface PaymentInitResult {
  configured: boolean;
  mode: 'LIVE' | 'TEST' | 'UNCONFIGURED';
  provider: string;
  status: 'PENDING' | 'AWAITING_PROVIDER_CONFIG';
  authorizationUrl: string | null;
  accessCode: string | null;
  channels: PaystackChannel[];
  note: string;
}

export interface PaystackVerifyResult {
  configured: boolean;
  reachable: boolean;
  verified: boolean;
  status: string;
  reference: string;
  amountSubunits: number;
  currency: string;
  channel: string | null;
  gatewayResponse: string | null;
  transactionId: string | null;
  paidAt: string | null;
  customerEmail: string | null;
  note: string;
}

export function getPaystackStatus() {
  const secretKey = (process.env['PAYSTACK_SECRET_KEY'] || '').trim();
  const webhookSecret = (process.env['PAYSTACK_WEBHOOK_SECRET'] || '').trim();
  const configured = secretKey.length > 0;
  const mode: 'LIVE' | 'TEST' | 'UNCONFIGURED' = !configured
    ? 'UNCONFIGURED'
    : secretKey.startsWith('sk_live_')
      ? 'LIVE'
      : 'TEST';
  return {
    provider: 'PAYSTACK_GH',
    configured,
    mode,
    channels: ['mobile_money', 'card'] as PaystackChannel[],
    hasExplicitWebhookSecret: webhookSecret.length > 0,
    missingEnv: configured ? [] : ['PAYSTACK_SECRET_KEY'],
    note: configured
      ? `Paystack Ghana (${mode}) active for Mobile Money (MTN, Telecel, AirtelTigo) and Card payments.`
      : 'Payment gateway awaiting configuration. Set PAYSTACK_SECRET_KEY in server environment secrets to process live Ghana MoMo and card payments.',
  };
}

export async function initiatePaymentWithProvider(params: {
  paymentRef: string;
  email: string;
  amount: number;
  currency: string;
  purpose: string;
  channels?: PaystackChannel[];
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<PaymentInitResult> {
  const statusInfo = getPaystackStatus();
  const secretKey = (process.env['PAYSTACK_SECRET_KEY'] || '').trim();
  const channels: PaystackChannel[] =
    params.channels && params.channels.length > 0 ? params.channels : ['mobile_money', 'card'];

  if (!secretKey) {
    return {
      configured: false,
      mode: 'UNCONFIGURED',
      provider: 'PAYSTACK_GH',
      status: 'AWAITING_PROVIDER_CONFIG',
      authorizationUrl: null,
      accessCode: null,
      channels,
      note: 'Payment gateway awaiting configuration. Set PAYSTACK_SECRET_KEY in server environment secrets to enable live Ghana MoMo and card payments.',
    };
  }

  const amountSubunits = Math.round(params.amount * 100);
  if (!Number.isFinite(amountSubunits) || amountSubunits < 100) {
    return {
      configured: true,
      mode: statusInfo.mode,
      provider: 'PAYSTACK_GH',
      status: 'AWAITING_PROVIDER_CONFIG',
      authorizationUrl: null,
      accessCode: null,
      channels,
      note: 'Payment amount must be at least 1.00.',
    };
  }

  try {
    const payload: Record<string, unknown> = {
      email: params.email,
      amount: amountSubunits,
      currency: params.currency || 'GHS',
      reference: params.paymentRef,
      channels,
      metadata: {
        ...(params.metadata || {}),
        purpose: params.purpose,
        custom_fields: [
          { display_name: 'Payment Purpose', variable_name: 'purpose', value: params.purpose },
          { display_name: 'Reference', variable_name: 'reference', value: params.paymentRef },
        ],
      },
    };
    if (params.callbackUrl) {
      payload.callback_url = params.callbackUrl;
    }

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; access_code?: string; reference?: string };
    };
    if (!response.ok || !data.status || !data.data?.authorization_url) {
      return {
        configured: true,
        mode: statusInfo.mode,
        provider: 'PAYSTACK_GH',
        status: 'AWAITING_PROVIDER_CONFIG',
        authorizationUrl: null,
        accessCode: null,
        channels,
        note: data.message || 'Payment provider did not return a checkout URL.',
      };
    }
    return {
      configured: true,
      mode: statusInfo.mode,
      provider: 'PAYSTACK_GH',
      status: 'PENDING',
      authorizationUrl: data.data.authorization_url,
      accessCode: data.data.access_code || null,
      channels,
      note: 'Complete your Mobile Money or Card payment via Paystack checkout.',
    };
  } catch (err) {
    console.error('Paystack initiation error:', err);
    return {
      configured: true,
      mode: statusInfo.mode,
      provider: 'PAYSTACK_GH',
      status: 'AWAITING_PROVIDER_CONFIG',
      authorizationUrl: null,
      accessCode: null,
      channels,
      note: 'Unable to reach Paystack right now. Payment remains unpaid.',
    };
  }
}

export async function verifyTransactionWithPaystack(reference: string): Promise<PaystackVerifyResult> {
  const secretKey = (process.env['PAYSTACK_SECRET_KEY'] || '').trim();
  if (!secretKey) {
    return {
      configured: false,
      reachable: false,
      verified: false,
      status: 'UNCONFIGURED',
      reference,
      amountSubunits: 0,
      currency: 'GHS',
      channel: null,
      gatewayResponse: null,
      transactionId: null,
      paidAt: null,
      customerEmail: null,
      note: 'PAYSTACK_SECRET_KEY is not configured on the server.',
    };
  }

  try {
    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}` },
      },
    );
    const data = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number;
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        channel?: string;
        gateway_response?: string;
        paid_at?: string | null;
        customer?: { email?: string };
      };
    };

    if (!response.ok || !data.status || !data.data) {
      return {
        configured: true,
        reachable: true,
        verified: false,
        status: 'UNKNOWN',
        reference,
        amountSubunits: 0,
        currency: 'GHS',
        channel: null,
        gatewayResponse: data.message || null,
        transactionId: null,
        paidAt: null,
        customerEmail: null,
        note: data.message || 'Could not verify transaction with Paystack.',
      };
    }

    const tx = data.data;
    const verified = tx.status === 'success';
    return {
      configured: true,
      reachable: true,
      verified,
      status: tx.status || 'unknown',
      reference: tx.reference || reference,
      amountSubunits: typeof tx.amount === 'number' ? tx.amount : 0,
      currency: tx.currency || 'GHS',
      channel: tx.channel || null,
      gatewayResponse: tx.gateway_response || null,
      transactionId: tx.id != null ? String(tx.id) : null,
      paidAt: tx.paid_at || null,
      customerEmail: tx.customer?.email || null,
      note: verified
        ? `Payment verified via Paystack (${tx.channel || 'online'}).`
        : tx.gateway_response || `Payment status: ${tx.status || 'pending'}.`,
    };
  } catch (err) {
    console.error('Paystack verify error:', err);
    return {
      configured: true,
      reachable: false,
      verified: false,
      status: 'ERROR',
      reference,
      amountSubunits: 0,
      currency: 'GHS',
      channel: null,
      gatewayResponse: null,
      transactionId: null,
      paidAt: null,
      customerEmail: null,
      note: 'Unable to reach Paystack verification endpoint right now.',
    };
  }
}

export function verifyPaystackWebhookSignature(rawBody: string, signature: string | undefined): boolean {
  // Paystack signs webhooks with HMAC-SHA512 using your Secret Key (or optional dedicated override secret)
  const secret = (process.env['PAYSTACK_WEBHOOK_SECRET'] || process.env['PAYSTACK_SECRET_KEY'] || '').trim();
  if (!secret || !signature || !rawBody) return false;
  const computed = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const a = Buffer.from(computed);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Live Video Provider Abstraction ──────────────────────────────────────────
export function getLiveVideoProviderStatus() {
  const configured = Boolean(
    process.env['LIVEKIT_URL'] &&
      process.env['LIVEKIT_API_KEY'] &&
      process.env['LIVEKIT_API_SECRET'],
  );
  return {
    provider: configured ? 'LIVEKIT' : 'SIGNALING_ONLY',
    configured,
    url: configured ? process.env['LIVEKIT_URL'] : null,
    missingEnv: configured ? [] : ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
    note: configured
      ? 'LiveKit SFU configured for broadcast video rooms.'
      : 'Real-time WebSocket signaling, chat, moderation, and purchase requests are active. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET for multi-viewer SFU streaming.',
  };
}

// ── Automatic Delivery Point & Collection Centre Assignment ──────────────────
export async function assignBestDeliveryPoint(areaId: string) {
  const allActive = await db
    .select()
    .from(deliveryPoints)
    .where(eq(deliveryPoints.active, true));

  const eligible = allActive.filter((dp) => {
    if (dp.currentLoadUnits >= dp.capacityUnits) return false;
    return dp.areaId === areaId || (Array.isArray(dp.coverageAreaIds) && dp.coverageAreaIds.includes(areaId));
  });

  if (eligible.length === 0) return null;

  // Prefer direct area match, then lowest utilisation ratio
  eligible.sort((a, b) => {
    const aDirect = a.areaId === areaId ? 0 : 1;
    const bDirect = b.areaId === areaId ? 0 : 1;
    if (aDirect !== bDirect) return aDirect - bDirect;
    return a.currentLoadUnits / a.capacityUnits - b.currentLoadUnits / b.capacityUnits;
  });

  return eligible[0];
}

export async function assignBestCollectionCentre(areaId: string | null, cityId: string | null) {
  const allActive = await db
    .select()
    .from(collectionCentres)
    .where(eq(collectionCentres.active, true));

  const eligible = allActive.filter((cc) => {
    if (cc.currentLoadUnits >= cc.capacityUnits) return false;
    if (areaId && (cc.areaId === areaId || (Array.isArray(cc.coverageAreaIds) && cc.coverageAreaIds.includes(areaId)))) {
      return true;
    }
    if (cityId && cc.cityId === cityId) return true;
    return false;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const aArea = areaId && a.areaId === areaId ? 0 : 1;
    const bArea = areaId && b.areaId === areaId ? 0 : 1;
    if (aArea !== bArea) return aArea - bArea;
    return a.currentLoadUnits / a.capacityUnits - b.currentLoadUnits / b.capacityUnits;
  });

  return eligible[0];
}

export async function resolveLocationSnapshotNames(areaId: string) {
  const [area] = await db.select().from(areas).where(eq(areas.id, areaId)).limit(1);
  if (!area) return null;
  const [city] = await db.select().from(cities).where(eq(cities.id, area.cityId)).limit(1);
  if (!city) return null;
  const [region] = await db.select().from(regions).where(eq(regions.id, city.regionId)).limit(1);
  if (!region) return null;
  const [country] = await db.select().from(countries).where(eq(countries.id, region.countryId)).limit(1);
  if (!country) return null;

  return { area, city, region, country };
}

export async function calculateDeliveryFee(params: {
  countryId: string;
  cityId?: string | null;
  areaId?: string | null;
  deliveryMethod: 'DELIVERY_POINT' | 'HOME_DELIVERY';
  serviceLevel: 'STANDARD' | 'PREMIUM';
  weightKg: number;
}) {
  const rules = await db
    .select()
    .from(deliveryPricingRules)
    .where(
      and(
        eq(deliveryPricingRules.countryId, params.countryId),
        eq(deliveryPricingRules.deliveryMethod, params.deliveryMethod),
        eq(deliveryPricingRules.serviceLevel, params.serviceLevel),
        eq(deliveryPricingRules.active, true),
      ),
    );

  // Pick most specific match: area -> city -> country default
  const matched =
    rules.find((r) => params.areaId && r.areaId === params.areaId) ||
    rules.find((r) => params.cityId && r.cityId === params.cityId && !r.areaId) ||
    rules.find((r) => !r.cityId && !r.areaId) ||
    null;

  if (!matched) {
    // Fallback configurable baseline — never permanently free
    const baseFee =
      params.serviceLevel === 'PREMIUM'
        ? params.deliveryMethod === 'HOME_DELIVERY'
          ? 35
          : 22
        : params.deliveryMethod === 'HOME_DELIVERY'
          ? 20
          : 10;
    const perKg = 1.5;
    const extraWeight = Math.max(0, params.weightKg - 2);
    const total = Number((baseFee + extraWeight * perKg).toFixed(2));
    return {
      totalFee: total,
      ruleId: null,
      ruleName: 'Platform default rate',
      baseFee,
      perKgFee: perKg,
      weightKg: params.weightKg,
      promoFreeApplied: false,
    };
  }

  if (matched.promoFreeActive) {
    return {
      totalFee: 0,
      ruleId: matched.id,
      ruleName: matched.name,
      baseFee: Number(matched.baseFee),
      perKgFee: Number(matched.perKgFee),
      weightKg: params.weightKg,
      promoFreeApplied: true,
    };
  }

  const baseFee = Number(matched.baseFee);
  const perKgFee = Number(matched.perKgFee);
  const sizeSurcharge = Number(matched.sizeSurcharge);
  const extraWeight = Math.max(0, params.weightKg - 2);
  const total = Number((baseFee + extraWeight * perKgFee + sizeSurcharge).toFixed(2));

  return {
    totalFee: total,
    ruleId: matched.id,
    ruleName: matched.name,
    baseFee,
    perKgFee,
    sizeSurcharge,
    weightKg: params.weightKg,
    promoFreeApplied: false,
  };
}

export function calculateProratedSubscription(monthlyPrice: number, startDate: Date = new Date()) {
  const year = startDate.getFullYear();
  const month = startDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const remainingDays = Math.max(1, daysInMonth - startDate.getDate() + 1);
  const proratedAmount = Number(((monthlyPrice * remainingDays) / daysInMonth).toFixed(2));
  const nextBillingDate = new Date(year, month + 1, 1);
  return {
    daysInMonth,
    remainingDays,
    monthlyPrice,
    proratedAmount,
    nextBillingDate: nextBillingDate.toISOString(),
  };
}
