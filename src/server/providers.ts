import crypto from 'crypto';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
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

const RESERVED_EMAIL_TLDS = new Set(['local', 'localhost', 'invalid', 'test', 'example', 'internal']);
const BASIC_PUBLIC_EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.([a-z]{2,})$/i;

export function isValidPublicEmail(email?: string | null): boolean {
  const cleaned = (email || '').trim().toLowerCase();
  if (!cleaned) return false;
  if (cleaned.endsWith('@whatsapp.dwadie.local') || cleaned.endsWith('@deleted.dwadie.local')) {
    return false;
  }
  const match = cleaned.match(BASIC_PUBLIC_EMAIL_RE);
  if (!match) return false;
  const tld = match[1].toLowerCase();
  return !RESERVED_EMAIL_TLDS.has(tld);
}

export function resolvePaystackEmail(rawEmail: string | undefined | null, fallbackRef: string): {
  email: string;
  usedFallback: boolean;
} {
  const cleaned = (rawEmail || '').trim().toLowerCase();
  if (isValidPublicEmail(cleaned)) {
    return { email: cleaned, usedFallback: false };
  }
  const configuredEmail = (process.env['PAYSTACK_FALLBACK_EMAIL'] || '').trim().toLowerCase();
  if (isValidPublicEmail(configuredEmail)) {
    return { email: configuredEmail, usedFallback: true };
  }
  const configuredDomain = (process.env['PAYSTACK_FALLBACK_EMAIL_DOMAIN'] || 'dwadiegh.com')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  const safeDomain = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(configuredDomain)
    ? configuredDomain
    : 'dwadiegh.com';
  const rawLocal = cleaned.includes('@') ? cleaned.split('@')[0] : fallbackRef;
  const safeLocal = (rawLocal || fallbackRef || 'payer')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 60) || 'payer';
  return { email: `${safeLocal}@${safeDomain}`, usedFallback: true };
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

  const { email: paystackEmail, usedFallback } = resolvePaystackEmail(params.email, params.paymentRef);

  try {
    const customFields: Array<{ display_name: string; variable_name: string; value: string }> = [
      { display_name: 'Payment Purpose', variable_name: 'purpose', value: params.purpose },
      { display_name: 'Reference', variable_name: 'reference', value: params.paymentRef },
    ];
    if (usedFallback && params.email) {
      customFields.push({
        display_name: 'Account Contact',
        variable_name: 'account_contact',
        value: params.email,
      });
    }

    const payload: Record<string, unknown> = {
      email: paystackEmail,
      amount: amountSubunits,
      currency: params.currency || 'GHS',
      reference: params.paymentRef,
      channels,
      metadata: {
        ...(params.metadata || {}),
        purpose: params.purpose,
        ...(usedFallback && params.email ? { accountContact: params.email } : {}),
        custom_fields: customFields,
      },
    };
    if (params.callbackUrl) {
      payload.callback_url = params.callbackUrl;
    }

    const response = await fetchWithTimeout(
      'https://api.paystack.co/transaction/initialize',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      15_000,
    );
    const data = (await response.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; access_code?: string; reference?: string };
    } | null;
    if (!response.ok || !data?.status || !data.data?.authorization_url) {
      const providerMsg = data?.message?.trim() || `HTTP ${response.status}`;
      console.error(`Paystack initialize failed (HTTP ${response.status}): ${providerMsg}`);
      return {
        configured: true,
        mode: statusInfo.mode,
        provider: 'PAYSTACK_GH',
        status: 'AWAITING_PROVIDER_CONFIG',
        authorizationUrl: null,
        accessCode: null,
        channels,
        note: data?.message?.trim() || `Payment provider did not return a checkout URL (HTTP ${response.status}).`,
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
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    console.error('Paystack initiation error:', isTimeout ? 'Request timed out (15s)' : err instanceof Error ? err.message : String(err));
    return {
      configured: true,
      mode: statusInfo.mode,
      provider: 'PAYSTACK_GH',
      status: 'AWAITING_PROVIDER_CONFIG',
      authorizationUrl: null,
      accessCode: null,
      channels,
      note: isTimeout
        ? 'Paystack took too long to respond. Please try again.'
        : 'Unable to reach Paystack right now. Payment remains unpaid.',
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
    const response = await fetchWithTimeout(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}` },
      },
      15_000,
    );
    const data = (await response.json().catch(() => null)) as {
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
    } | null;

    if (!response.ok || !data?.status || !data.data) {
      const providerMsg = data?.message?.trim() || `HTTP ${response.status}`;
      console.error(`Paystack verify failed (HTTP ${response.status}): ${providerMsg}`);
      return {
        configured: true,
        reachable: true,
        verified: false,
        status: 'UNKNOWN',
        reference,
        amountSubunits: 0,
        currency: 'GHS',
        channel: null,
        gatewayResponse: data?.message?.trim() || null,
        transactionId: null,
        paidAt: null,
        customerEmail: null,
        note: data?.message?.trim() || `Could not verify transaction with Paystack (HTTP ${response.status}).`,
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
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    console.error('Paystack verify error:', isTimeout ? 'Request timed out (15s)' : err instanceof Error ? err.message : String(err));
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
      note: isTimeout
        ? 'Paystack verification timed out. Please try verifying again in a moment.'
        : 'Unable to reach Paystack verification endpoint right now.',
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
function getNormalizedLiveKitConfig() {
  const rawUrl = (process.env['LIVEKIT_URL'] || '').trim();
  const apiKey = (process.env['LIVEKIT_API_KEY'] || '').trim();
  const apiSecret = (process.env['LIVEKIT_API_SECRET'] || '').trim();
  const validUrl = rawUrl.startsWith('wss://') || rawUrl.startsWith('ws://') ? rawUrl : '';
  const configured = Boolean(validUrl && apiKey && apiSecret);
  return { configured, url: validUrl, apiKey, apiSecret };
}

export function getLiveVideoProviderStatus() {
  const cfg = getNormalizedLiveKitConfig();
  return {
    provider: cfg.configured ? 'LIVEKIT' : 'SIGNALING_ONLY',
    configured: cfg.configured,
    url: cfg.configured ? cfg.url : null,
    missingEnv: cfg.configured ? [] : ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
    note: cfg.configured
      ? 'Dwadie Live video configured for live camera & microphone broadcasts.'
      : 'Real-time chat, moderation, and purchase requests are active. Live video credentials are not configured yet.',
  };
}

export async function createLiveKitRoomToken(params: {
  roomName: string;
  identity: string;
  displayName: string;
  role: 'HOST' | 'SPEAKER' | 'VIEWER' | 'OBSERVER';
  marketId: string | null;
  canPublishAudio: boolean;
  canPublishVideo: boolean;
  isRoomAdmin?: boolean;
}) {
  const cfg = getNormalizedLiveKitConfig();
  if (!cfg.configured) {
    return null;
  }

  const sources: TrackSource[] = [];
  if (params.canPublishAudio) sources.push(TrackSource.MICROPHONE);
  if (params.canPublishVideo) sources.push(TrackSource.CAMERA);
  const canPublish = sources.length > 0;

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: params.identity,
    name: params.displayName,
    ttl: '2h',
    metadata: JSON.stringify({
      role: params.role,
      marketId: params.marketId,
    }),
  });

  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canSubscribe: true,
    canPublish,
    canPublishSources: canPublish ? sources : undefined,
    canPublishData: false,
    roomAdmin: Boolean(params.isRoomAdmin),
  });

  const token = await at.toJwt();
  return {
    url: cfg.url,
    roomName: params.roomName,
    token,
    identity: params.identity,
    canPublishAudio: params.canPublishAudio,
    canPublishVideo: params.canPublishVideo,
  };
}

export async function syncLiveKitModeration(params: {
  roomName: string;
  targetIdentity: string;
  action: 'APPROVE_SPEAK' | 'APPROVE_VIDEO' | 'MUTE' | 'REMOVE' | 'BLOCK';
}): Promise<void> {
  const cfg = getNormalizedLiveKitConfig();
  if (!cfg.configured) return;

  try {
    const httpUrl = cfg.url.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
    const client = new RoomServiceClient(httpUrl, cfg.apiKey, cfg.apiSecret);

    if (params.action === 'REMOVE' || params.action === 'BLOCK') {
      await client.removeParticipant(params.roomName, params.targetIdentity);
      return;
    }

    if (params.action === 'MUTE') {
      await client.updateParticipant(params.roomName, params.targetIdentity, {
        permission: {
          canSubscribe: true,
          canPublish: false,
          canPublishData: false,
          canPublishSources: [],
        },
      });
      return;
    }

    if (params.action === 'APPROVE_SPEAK') {
      await client.updateParticipant(params.roomName, params.targetIdentity, {
        permission: {
          canSubscribe: true,
          canPublish: true,
          canPublishData: false,
          canPublishSources: [TrackSource.MICROPHONE],
        },
      });
      return;
    }

    if (params.action === 'APPROVE_VIDEO') {
      await client.updateParticipant(params.roomName, params.targetIdentity, {
        permission: {
          canSubscribe: true,
          canPublish: true,
          canPublishData: false,
          canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA],
        },
      });
    }
  } catch (err) {
    // Best-effort sync (participant may not have connected to LiveKit yet)
    console.warn('LiveKit moderation sync skipped:', err instanceof Error ? err.message : String(err));
  }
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

// ── WhatsApp OTP Providers (Message Central primary, Novu fallback) ───────────
// ITU-T E.164 calling code prefixes sorted longest-first for reliable splitting.
// Never restricts customer recipients to the sender's country (+971 UAE).
const E164_CALLING_CODES: readonly string[] = [
  // 3-digit codes
  '211', '212', '213', '216', '218', '220', '221', '222', '223', '224', '225', '226', '227', '228', '229',
  '230', '231', '232', '233', '234', '235', '236', '237', '238', '239', '240', '241', '242', '243', '244',
  '245', '246', '247', '248', '249', '250', '251', '252', '253', '254', '255', '256', '257', '258', '260',
  '261', '262', '263', '264', '265', '266', '267', '268', '269', '290', '291', '297', '298', '299',
  '350', '351', '352', '353', '354', '355', '356', '357', '358', '359', '370', '371', '372', '373', '374',
  '375', '376', '377', '378', '380', '381', '382', '383', '385', '386', '387', '389', '420', '421', '423',
  '500', '501', '502', '503', '504', '505', '506', '507', '508', '509', '590', '591', '592', '593', '594',
  '595', '596', '597', '598', '599', '670', '672', '673', '674', '675', '676', '677', '678', '679', '680',
  '681', '682', '683', '685', '686', '687', '688', '689', '690', '691', '692', '850', '852', '853', '855',
  '856', '880', '886', '960', '961', '962', '963', '964', '965', '966', '967', '968', '970', '971', '972',
  '973', '974', '975', '976', '977', '992', '993', '994', '995', '996', '998',
  // 2-digit codes
  '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84',
  '86', '90', '91', '92', '93', '94', '95', '98',
  // 1-digit codes
  '1', '7',
];

const MC_VERIFICATION_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

export function normalizeWhatsAppNumber(raw: string, selectedCountryCode?: string): string | null {
  let cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  // Convert international 00 prefix to +
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  // If user already supplied full E.164 international format (+...), validate directly
  if (cleaned.startsWith('+')) {
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
  }

  // If an explicit country code was chosen (e.g. '233' Ghana, '44' UK, '234' Nigeria, '1' US, '971' UAE)
  const ccDigits = (selectedCountryCode || '').trim().replace(/\D/g, '');
  if (/^[1-9]\d{0,2}$/.test(ccDigits) && /^\d+$/.test(cleaned)) {
    // User already typed country code without '+'
    if (cleaned.startsWith(ccDigits) && cleaned.length >= ccDigits.length + 6 && cleaned.length <= 15) {
      return `+${cleaned}`;
    }
    // Strip a single trunk leading '0' (e.g. Ghana 024..., Nigeria 080..., UK 07..., UAE 050...)
    const national = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned;
    const candidate = `+${ccDigits}${national}`;
    if (/^\+[1-9]\d{7,14}$/.test(candidate)) {
      return candidate;
    }
    return null;
  }

  // Default Ghanaian local format: 0XXXXXXXXX -> +233XXXXXXXXX
  if (/^0\d{9}$/.test(cleaned)) {
    return `+233${cleaned.slice(1)}`;
  }
  // Ghanaian format without plus: 233XXXXXXXXX -> +233XXXXXXXXX
  if (/^233\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  // Any known international format entered without leading '+' (10–15 digits)
  if (/^[1-9]\d{9,14}$/.test(cleaned)) {
    const split = splitE164ForMessageCentral(`+${cleaned}`);
    if (split) return `+${cleaned}`;
  }
  return null;
}

export function splitE164ForMessageCentral(
  e164: string,
  hintCountryCode?: string,
): { countryCode: string; mobileNumber: string } | null {
  const normalized = e164.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) return null;
  const digits = normalized.slice(1);

  const hintDigits = (hintCountryCode || '').trim().replace(/\D/g, '');
  if (/^[1-9]\d{0,2}$/.test(hintDigits) && digits.startsWith(hintDigits)) {
    const mobileNumber = digits.slice(hintDigits.length);
    if (mobileNumber.length >= 5 && mobileNumber.length <= 13) {
      return { countryCode: hintDigits, mobileNumber };
    }
  }

  for (const prefix of E164_CALLING_CODES) {
    if (digits.startsWith(prefix)) {
      const mobileNumber = digits.slice(prefix.length);
      if (mobileNumber.length >= 5 && mobileNumber.length <= 13) {
        return { countryCode: prefix, mobileNumber };
      }
    }
  }
  return null;
}

const MC_COUNTRY_NAME_MAP: Readonly<Record<string, string>> = {
  'united arab emirates': '971',
  uae: '971',
  ae: '971',
  ghana: '233',
  gh: '233',
  nigeria: '234',
  ng: '234',
  india: '91',
  in: '91',
  'united kingdom': '44',
  uk: '44',
  gb: '44',
  'united states': '1',
  usa: '1',
  us: '1',
  canada: '1',
  ca: '1',
  'south africa': '27',
  za: '27',
  kenya: '254',
  ke: '254',
};

function resolveMessageCentralSenderCountry(): string {
  const raw = (process.env['MESSAGE_CENTRAL_SENDER_COUNTRY'] || '').trim();
  if (raw) {
    const digitsOnly = raw.replace(/\D/g, '');
    if (/^[1-9]\d{0,2}$/.test(digitsOnly) && !/[a-zA-Z]/.test(raw)) {
      return digitsOnly;
    }
    const mapped = MC_COUNTRY_NAME_MAP[raw.toLowerCase()];
    if (mapped) return mapped;
  }

  const senderNumber = (process.env['MESSAGE_CENTRAL_SENDER_NUMBER'] || '').trim();
  if (senderNumber) {
    const normalizedSender = normalizeWhatsAppNumber(senderNumber);
    if (normalizedSender) {
      const split = splitE164ForMessageCentral(normalizedSender);
      if (split) return split.countryCode;
    }
  }

  return '971';
}

function getSafeMessageCentralBaseUrl(): string {
  const defaultUrl = 'https://cpaas.messagecentral.com';
  const raw = (process.env['MESSAGE_CENTRAL_API_URL'] || defaultUrl).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return defaultUrl;
    const host = parsed.hostname.toLowerCase();
    // Legacy VerifyNow endpoints live on cpaas.messagecentral.com
    const isCpaasHost = host === 'cpaas.messagecentral.com' || (host.startsWith('cpaas') && host.endsWith('.messagecentral.com'));
    if (!isCpaasHost) {
      return defaultUrl;
    }
    return parsed.origin;
  } catch {
    return defaultUrl;
  }
}

function getSafeMessageCentralWhatsAppBaseUrl(): string {
  const defaultUrl = 'https://whatsapp.messagecentral.com/whatsapp';
  const raw = (
    process.env['MESSAGE_CENTRAL_WA_API_URL'] ||
    process.env['MESSAGE_CENTRAL_API_URL'] ||
    defaultUrl
  )
    .trim()
    .replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return defaultUrl;
    const host = parsed.hostname.toLowerCase();
    if (host === 'whatsapp.messagecentral.com') {
      const path = parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${path || '/whatsapp'}`;
    }
    if (host.endsWith('.messagecentral.com') && host.includes('whatsapp')) {
      const path = parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${path || '/whatsapp'}`;
    }
    return defaultUrl;
  } catch {
    return defaultUrl;
  }
}

function isMessageCentralWhatsAppNowConfiguredHint(): boolean {
  const waApiUrl = (process.env['MESSAGE_CENTRAL_WA_API_URL'] || '').trim().toLowerCase();
  const apiUrl = (process.env['MESSAGE_CENTRAL_API_URL'] || '').trim().toLowerCase();
  const waKey = (process.env['MESSAGE_CENTRAL_WA_API_KEY'] || '').trim();
  const waTemplateId = (process.env['MESSAGE_CENTRAL_WA_TEMPLATE_ID'] || '').trim();
  const waProjectId = (process.env['MESSAGE_CENTRAL_WA_PROJECT_ID'] || '').trim();
  const senderId = (process.env['MESSAGE_CENTRAL_SENDER_ID'] || '').trim();
  return Boolean(
    waApiUrl ||
    waKey ||
    waTemplateId ||
    waProjectId ||
    apiUrl.includes('whatsapp.messagecentral.com') ||
    /^WA-/i.test(senderId),
  );
}

export function getMessageCentralWhatsAppNowStatus() {
  const apiUrl = getSafeMessageCentralWhatsAppBaseUrl();
  const waKey = (process.env['MESSAGE_CENTRAL_WA_API_KEY'] || '').trim();
  const fallbackKey = (process.env['MESSAGE_CENTRAL_KEY'] || '').trim();
  const apiKey = waKey || fallbackKey;
  const waProjectId = (process.env['MESSAGE_CENTRAL_WA_PROJECT_ID'] || '').trim();
  const senderId = (process.env['MESSAGE_CENTRAL_SENDER_ID'] || '').trim();
  const projectId = waProjectId || (/^WA-/i.test(senderId) ? senderId : '');
  const templateId = (process.env['MESSAGE_CENTRAL_WA_TEMPLATE_ID'] || '').trim();
  const otpParam = (process.env['MESSAGE_CENTRAL_WA_OTP_PARAM'] || '').trim();

  const missingEnv: string[] = [];
  if (!apiKey) missingEnv.push('MESSAGE_CENTRAL_WA_API_KEY (or MESSAGE_CENTRAL_KEY)');
  if (!projectId) missingEnv.push('MESSAGE_CENTRAL_WA_PROJECT_ID (or WA-... in MESSAGE_CENTRAL_SENDER_ID)');
  if (!templateId) missingEnv.push('MESSAGE_CENTRAL_WA_TEMPLATE_ID');

  const senderCountry = resolveMessageCentralSenderCountry();
  const senderNumber = (process.env['MESSAGE_CENTRAL_SENDER_NUMBER'] || '').trim();

  return {
    provider: 'MESSAGE_CENTRAL_NOW' as const,
    configured: missingEnv.length === 0,
    hasAnyConfig: Boolean(apiKey || projectId || templateId || isMessageCentralWhatsAppNowConfiguredHint()),
    apiUrl,
    hasApiKey: Boolean(apiKey),
    hasProjectId: Boolean(projectId),
    hasTemplateId: Boolean(templateId),
    otpParam: otpParam || null,
    senderRegionHint: getSenderRegionHint(senderCountry, senderNumber),
    missingEnv,
  };
}

function isValidStandardBase64(val: string): boolean {
  if (!val || val.length % 4 !== 0) return false;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(val);
}

function getSenderRegionHint(senderCountry: string, senderNumber: string): string | null {
  const cleanCountry = senderCountry.replace(/\D/g, '');
  const cleanNum = senderNumber.trim();
  if (cleanCountry === '971' || cleanNum.startsWith('+971')) return 'UAE (+971)';
  if (cleanCountry === '233' || cleanNum.startsWith('+233')) return 'Ghana (+233)';
  if (cleanCountry) return `Country +${cleanCountry}`;
  return cleanNum ? 'Configured' : null;
}

export function getMessageCentralStatus() {
  const customerId = (process.env['MESSAGE_CENTRAL_CUSTOMER_ID'] || '').trim();
  const authToken = (process.env['MESSAGE_CENTRAL_AUTH_TOKEN'] || '').trim();
  const key = (process.env['MESSAGE_CENTRAL_KEY'] || '').trim();
  const senderCountry = resolveMessageCentralSenderCountry();
  const senderNumber = (process.env['MESSAGE_CENTRAL_SENDER_NUMBER'] || '').trim();
  const senderId = (process.env['MESSAGE_CENTRAL_SENDER_ID'] || '').trim();
  const email = (process.env['MESSAGE_CENTRAL_EMAIL'] || '').trim();
  const apiUrl = getSafeMessageCentralBaseUrl();
  const configuredApiUrl = (process.env['MESSAGE_CENTRAL_API_URL'] || '').trim();

  const missingEnv: string[] = [];
  if (!authToken) {
    if (!customerId) missingEnv.push('MESSAGE_CENTRAL_CUSTOMER_ID');
    if (!key) missingEnv.push('MESSAGE_CENTRAL_KEY');
  }

  const configured = Boolean(authToken || (customerId && key));
  return {
    provider: 'MESSAGE_CENTRAL' as const,
    configured,
    apiUrl,
    apiUrlCorrected: Boolean(configuredApiUrl && !configuredApiUrl.toLowerCase().includes('cpaas.messagecentral.com')),
    keyLooksBase64: Boolean(key && isValidStandardBase64(key)),
    senderConfigured: Boolean(senderNumber || senderId || configured),
    senderRegionHint: getSenderRegionHint(senderCountry, senderNumber),
    hasSenderCountry: Boolean(senderCountry),
    hasEmail: Boolean(email),
    usesStaticToken: Boolean(authToken),
    missingEnv,
  };
}

let mcTokenCache: { token: string; expiresAt: number } | null = null;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 12_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getMessageCentralAuthToken(forceRefresh = false): Promise<{ token: string | null; error?: string }> {
  const staticToken = (process.env['MESSAGE_CENTRAL_AUTH_TOKEN'] || '').trim();
  if (staticToken) {
    return { token: staticToken };
  }

  if (!forceRefresh && mcTokenCache && mcTokenCache.expiresAt > Date.now()) {
    return { token: mcTokenCache.token };
  }

  const customerId = (process.env['MESSAGE_CENTRAL_CUSTOMER_ID'] || '').trim();
  const rawKey = (process.env['MESSAGE_CENTRAL_KEY'] || '').trim();
  const email = (process.env['MESSAGE_CENTRAL_EMAIL'] || '').trim();
  const senderCountry = resolveMessageCentralSenderCountry();

  if (!customerId || !rawKey) {
    return { token: null, error: 'Message Central credentials are not configured.' };
  }

  const baseUrl = getSafeMessageCentralBaseUrl();
  // If user pasted a plain password instead of Base64, encode it automatically; otherwise try raw first then encoded
  const keyCandidates = isValidStandardBase64(rawKey)
    ? [rawKey]
    : [Buffer.from(rawKey, 'utf8').toString('base64')];

  let lastMsg = '';
  let lastStatus = 0;

  for (const key of keyCandidates) {
    const paramVariants: Array<URLSearchParams> = [
      (() => {
        const p = new URLSearchParams({ customerId, key, scope: 'NEW' });
        if (senderCountry && /^[1-9]\d{0,2}$/.test(senderCountry)) p.set('country', senderCountry);
        if (email) p.set('email', email);
        return p;
      })(),
      // Minimal retry without optional country/email in case tenant registration country differs
      new URLSearchParams({ customerId, key, scope: 'NEW' }),
    ];

    for (const params of paramVariants) {
      try {
        const res = await fetchWithTimeout(`${baseUrl}/auth/v1/authentication/token?${params.toString()}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        lastStatus = res.status;

        const body = (await res.json().catch(() => ({}))) as {
          token?: string;
          status?: number;
          responseCode?: number | string;
          message?: string;
          data?: { token?: string };
        };
        const token = typeof body.token === 'string'
          ? body.token.trim()
          : typeof body.data?.token === 'string'
            ? body.data.token.trim()
            : '';

        if (res.ok && token) {
          mcTokenCache = {
            token,
            expiresAt: Date.now() + 30 * 60 * 1000,
          };
          return { token };
        }

        lastMsg = typeof body.message === 'string' ? body.message.trim() : '';
        console.error(
          `Message Central token request failed (HTTP ${res.status}, code ${body.responseCode ?? body.status ?? 'n/a'}, msg: ${lastMsg || 'none'})`,
        );

        // If credentials themselves are wrong, no point retrying another parameter variant
        if (/password is wrong|invalid.*customer/i.test(lastMsg)) {
          return {
            token: null,
            error:
              'Message Central rejected the login password in MESSAGE_CENTRAL_KEY. Set MESSAGE_CENTRAL_KEY to your Base64-encoded Message Central dashboard password (or add MESSAGE_CENTRAL_AUTH_TOKEN directly from Message Central API Credentials).',
          };
        }
      } catch (err) {
        console.error('Message Central token request error:', err instanceof Error ? err.message : String(err));
        return { token: null, error: 'Unable to reach Message Central authentication service right now.' };
      }
    }
  }

  return {
    token: null,
    error: lastMsg
      ? `Message Central authentication failed (${lastMsg}). Update MESSAGE_CENTRAL_KEY with your Base64-encoded account password (or set MESSAGE_CENTRAL_AUTH_TOKEN) and ensure MESSAGE_CENTRAL_API_URL is https://cpaas.messagecentral.com.`
      : `Could not authenticate with Message Central (HTTP ${lastStatus || 0}). Verify MESSAGE_CENTRAL_CUSTOMER_ID and MESSAGE_CENTRAL_KEY (Base64-encoded password) or set MESSAGE_CENTRAL_AUTH_TOKEN.`,
  };
}

export async function sendWhatsAppOtpViaMessageCentral(params: {
  whatsappNumber: string;
  countryCode?: string;
  otpLength?: number;
}): Promise<{
  configured: boolean;
  sent: boolean;
  verificationId?: string;
  recipientCountryCode?: string;
  message?: string;
}> {
  const status = getMessageCentralStatus();
  if (!status.configured) {
    return {
      configured: false,
      sent: false,
      message: `WhatsApp OTP delivery via Message Central is not configured yet. Add ${status.missingEnv.join(' and ')} in your server environment variables.`,
    };
  }

  const split = splitE164ForMessageCentral(params.whatsappNumber, params.countryCode);
  if (!split) {
    return {
      configured: true,
      sent: false,
      message: 'Enter a valid Ghanaian (+233) or international WhatsApp phone number.',
    };
  }

  const otpLength = Math.min(8, Math.max(4, params.otpLength ?? 6));
  const rawSenderId = (process.env['MESSAGE_CENTRAL_SENDER_ID'] || '').trim();
  const senderId = /^[A-Za-z0-9]{3,20}$/.test(rawSenderId) ? rawSenderId : '';
  const baseUrl = status.apiUrl;

  for (let attempt = 0; attempt < 2; attempt++) {
    const auth = await getMessageCentralAuthToken(attempt > 0);
    if (!auth.token) {
      return { configured: true, sent: false, message: auth.error };
    }

    const query = new URLSearchParams({
      countryCode: split.countryCode,
      flowType: 'WHATSAPP',
      mobileNumber: split.mobileNumber,
      otpLength: String(otpLength),
    });
    if (senderId) {
      query.set('senderId', senderId);
    }

    try {
      const response = await fetchWithTimeout(`${baseUrl}/verification/v3/send?${query.toString()}`, {
        method: 'POST',
        headers: {
          authToken: auth.token,
          Accept: 'application/json',
        },
      });

      const body = (await response.json().catch(() => ({}))) as {
        responseCode?: number | string;
        message?: string;
        data?: {
          verificationId?: string | number;
          responseCode?: string | number;
          errorMessage?: string | null;
        };
      };

      // Retry once with a refreshed token if token expired (only when not using a static token)
      if ((response.status === 401 || String(body.responseCode) === '800') && attempt === 0 && !status.usesStaticToken) {
        mcTokenCache = null;
        continue;
      }

      const rawId = body.data?.verificationId != null ? String(body.data.verificationId).trim() : '';
      const mcCode = String(body.data?.responseCode ?? body.responseCode ?? response.status);
      if (!response.ok || (mcCode !== '200' && mcCode !== '201') || !MC_VERIFICATION_ID_RE.test(rawId)) {
        const providerMsg = typeof body.data?.errorMessage === 'string' && body.data.errorMessage.trim()
          ? body.data.errorMessage.trim()
          : typeof body.message === 'string' && body.message.trim()
            ? body.message.trim()
            : '';
        console.error(
          `Message Central send failed (HTTP ${response.status}, code ${mcCode}, msg: ${providerMsg || 'none'}) for country +${split.countryCode}`,
        );
        const isRouteIssue = /country|route|template|sender|whatsapp|unsupported|disabled/i.test(providerMsg);
        return {
          configured: true,
          sent: false,
          recipientCountryCode: split.countryCode,
          message: isRouteIssue
            ? `Message Central could not send WhatsApp OTP to +${split.countryCode} numbers yet (${providerMsg}). Confirm your approved WhatsApp sender and +${split.countryCode} destination routing in Message Central.`
            : providerMsg
              ? `Could not deliver the WhatsApp verification code: ${providerMsg}`
              : 'Could not deliver the WhatsApp verification code right now. Please try again shortly or verify your Message Central WhatsApp setup.',
        };
      }

      return {
        configured: true,
        sent: true,
        verificationId: rawId,
        recipientCountryCode: split.countryCode,
      };
    } catch (err) {
      console.error('Message Central send request error:', err instanceof Error ? err.message : String(err));
      return {
        configured: true,
        sent: false,
        message: 'Unable to reach Message Central right now. Please try again shortly.',
      };
    }
  }

  return {
    configured: true,
    sent: false,
    message: 'Could not authenticate with Message Central right now.',
  };
}

export async function verifyWhatsAppOtpViaMessageCentral(params: {
  verificationId: string;
  code: string;
  whatsappNumber?: string | null;
}): Promise<{
  verified: boolean;
  reason?: 'WRONG_CODE' | 'EXPIRED' | 'ALREADY_USED' | 'PROVIDER_ERROR';
  message?: string;
}> {
  if (!MC_VERIFICATION_ID_RE.test(params.verificationId) || !/^\d{4,8}$/.test(params.code)) {
    return { verified: false, reason: 'WRONG_CODE', message: 'Invalid verification code format.' };
  }

  const status = getMessageCentralStatus();
  if (!status.configured) {
    return {
      verified: false,
      reason: 'PROVIDER_ERROR',
      message: 'Message Central is not configured on the server.',
    };
  }

  const split = params.whatsappNumber ? splitE164ForMessageCentral(params.whatsappNumber) : null;
  const baseUrl = status.apiUrl;
  for (let attempt = 0; attempt < 2; attempt++) {
    const auth = await getMessageCentralAuthToken(attempt > 0);
    if (!auth.token) {
      return { verified: false, reason: 'PROVIDER_ERROR', message: auth.error || 'Could not authenticate with Message Central.' };
    }

    const query = new URLSearchParams({
      verificationId: params.verificationId,
      code: params.code,
    });
    if (split) {
      query.set('countryCode', split.countryCode);
      query.set('mobileNumber', split.mobileNumber);
    }

    try {
      const response = await fetchWithTimeout(`${baseUrl}/verification/v3/validateOtp?${query.toString()}`, {
        method: 'GET',
        headers: {
          authToken: auth.token,
          Accept: 'application/json',
        },
      });

      const body = (await response.json().catch(() => ({}))) as {
        responseCode?: number | string;
        message?: string;
        data?: {
          responseCode?: string | number;
          verificationStatus?: string;
          errorMessage?: string | null;
        };
      };

      if ((response.status === 401 || String(body.responseCode) === '800') && attempt === 0 && !status.usesStaticToken) {
        mcTokenCache = null;
        continue;
      }

      const mcCode = String(body.data?.responseCode ?? body.responseCode ?? response.status);
      const verStatus = String(body.data?.verificationStatus || '').toUpperCase();

      if (response.ok && (verStatus === 'VERIFICATION_COMPLETED' || (!verStatus && mcCode === '200'))) {
        return { verified: true };
      }
      if (mcCode === '702' || verStatus.includes('WRONG')) {
        return { verified: false, reason: 'WRONG_CODE', message: 'Incorrect verification code.' };
      }
      if (mcCode === '705' || verStatus.includes('EXPIRED')) {
        return { verified: false, reason: 'EXPIRED', message: 'Verification code has expired. Request a new code.' };
      }
      if (mcCode === '703' || verStatus.includes('ALREADY_VERIFIED')) {
        return { verified: false, reason: 'ALREADY_USED', message: 'This verification code has already been used. Request a new code.' };
      }

      console.error(
        `Message Central validateOtp failed (HTTP ${response.status}, code ${mcCode}, status ${verStatus || 'none'}, msg: ${body.data?.errorMessage || body.message || 'none'})`,
      );
      return {
        verified: false,
        reason: 'WRONG_CODE',
        message: 'Could not verify that code. Check the 6 digits or request a new code.',
      };
    } catch (err) {
      console.error('Message Central validateOtp error:', err instanceof Error ? err.message : String(err));
      return {
        verified: false,
        reason: 'PROVIDER_ERROR',
        message: 'Unable to reach Message Central to verify your code. Please try again.',
      };
    }
  }

  return { verified: false, reason: 'PROVIDER_ERROR', message: 'Could not verify code with Message Central right now.' };
}

const mcWaTemplateParamCache = new Map<string, { paramNames: string[]; expiresAt: number }>();

async function resolveWhatsAppNowOtpParamNames(params: {
  baseUrl: string;
  apiKey: string;
  templateId: string;
}): Promise<string[]> {
  const override = (process.env['MESSAGE_CENTRAL_WA_OTP_PARAM'] || '').trim();
  if (override) {
    return [override];
  }

  const cacheKey = `${params.baseUrl}|${params.templateId}`;
  const cached = mcWaTemplateParamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.paramNames;
  }

  try {
    const res = await fetchWithTimeout(
      `${params.baseUrl}/api/v1/broadcasts/templates/${encodeURIComponent(params.templateId)}/parameter-definitions`,
      {
        method: 'GET',
        headers: {
          'x-api-key': params.apiKey,
          Accept: 'application/json',
        },
      },
      8_000,
    );
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        data?: { headers?: unknown };
      };
      const headers = Array.isArray(body.data?.headers)
        ? body.data.headers.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        : [];
      const dynamicParams = headers.filter(
        (h) => !['country_code', 'phone_number', 'mobile_number'].includes(h.trim().toLowerCase()),
      );
      if (dynamicParams.length > 0) {
        mcWaTemplateParamCache.set(cacheKey, {
          paramNames: dynamicParams,
          expiresAt: Date.now() + 15 * 60 * 1000,
        });
        return dynamicParams;
      }
    }
  } catch (err) {
    console.warn('Message Central WhatsApp Now parameter lookup skipped:', err instanceof Error ? err.message : String(err));
  }

  return ['body_1'];
}

export async function sendWhatsAppOtpViaMessageCentralNow(params: {
  whatsappNumber: string;
  countryCode?: string;
  otpCode: string;
}): Promise<{
  configured: boolean;
  sent: boolean;
  messageId?: string;
  whatsappMessageId?: string;
  recipientCountryCode?: string;
  message?: string;
}> {
  const status = getMessageCentralWhatsAppNowStatus();
  if (!status.configured) {
    return {
      configured: false,
      sent: false,
      message: `Message Central WhatsApp Now is missing: ${status.missingEnv.join(', ')}. Add these in your server environment variables from your WhatsApp Now dashboard (whatsapp.messagecentral.com).`,
    };
  }

  const split = splitE164ForMessageCentral(params.whatsappNumber, params.countryCode);
  if (!split) {
    return {
      configured: true,
      sent: false,
      message: 'Enter a valid Ghanaian (+233) or international WhatsApp phone number.',
    };
  }

  const apiKey = ((process.env['MESSAGE_CENTRAL_WA_API_KEY'] || '').trim() || (process.env['MESSAGE_CENTRAL_KEY'] || '').trim());
  const projectId = (
    (process.env['MESSAGE_CENTRAL_WA_PROJECT_ID'] || '').trim() ||
    (process.env['MESSAGE_CENTRAL_SENDER_ID'] || '').trim()
  );
  const templateId = (process.env['MESSAGE_CENTRAL_WA_TEMPLATE_ID'] || '').trim();
  const baseUrl = status.apiUrl;

  const paramNames = await resolveWhatsAppNowOtpParamNames({ baseUrl, apiKey, templateId });
  const form = new FormData();
  form.set('template_id', templateId);
  form.set('country_code', split.countryCode);
  form.set('phone_number', split.mobileNumber);
  // Populate the primary OTP variable (and any matching OTP button copy-code parameter if defined)
  for (const name of paramNames) {
    form.set(name, params.otpCode);
  }

  try {
    const response = await fetchWithTimeout(`${baseUrl}/api/v1/broadcasts/single`, {
      method: 'POST',
      headers: {
        'X-Project-Id': projectId,
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
      body: form,
    });

    const body = (await response.json().catch(() => ({}))) as {
      responseCode?: number | string;
      response?: string;
      message?: string;
      data?: {
        messageId?: string;
        recipientWaId?: string;
        whatsappMessageId?: string;
        status?: string;
      };
    };

    const codeNum = Number(body.responseCode ?? response.status);
    const ok = response.ok && (codeNum === 2000 || codeNum === 200 || String(body.response || '').toUpperCase() === 'SUCCESS');

    if (!ok) {
      const providerMsg = typeof body.message === 'string' ? body.message.trim() : '';
      console.error(
        `Message Central WhatsApp Now send failed (HTTP ${response.status}, code ${body.responseCode ?? 'n/a'}, msg: ${providerMsg || 'none'}) for country +${split.countryCode}`,
      );
      if (response.status === 401 || codeNum === 4010 || /invalid api key/i.test(providerMsg)) {
        return {
          configured: true,
          sent: false,
          recipientCountryCode: split.countryCode,
          message:
            'Message Central WhatsApp Now rejected the API key (Invalid API key). Copy your active API key from whatsapp.messagecentral.com → API Keys and update MESSAGE_CENTRAL_WA_API_KEY (or MESSAGE_CENTRAL_KEY) in your server environment variables.',
        };
      }
      if (/template/i.test(providerMsg)) {
        return {
          configured: true,
          sent: false,
          recipientCountryCode: split.countryCode,
          message: `Message Central WhatsApp Now template error: ${providerMsg}. Verify MESSAGE_CENTRAL_WA_TEMPLATE_ID matches an approved Meta OTP template in your project.`,
        };
      }
      if (/project/i.test(providerMsg)) {
        return {
          configured: true,
          sent: false,
          recipientCountryCode: split.countryCode,
          message: `Message Central WhatsApp Now project error: ${providerMsg}. Verify MESSAGE_CENTRAL_WA_PROJECT_ID (or MESSAGE_CENTRAL_SENDER_ID) matches your WA-... project ID.`,
        };
      }
      return {
        configured: true,
        sent: false,
        recipientCountryCode: split.countryCode,
        message: providerMsg
          ? `Could not deliver the WhatsApp verification code: ${providerMsg}`
          : 'Could not deliver the WhatsApp verification code via Message Central WhatsApp Now. Please try again shortly.',
      };
    }

    return {
      configured: true,
      sent: true,
      messageId: body.data?.messageId,
      whatsappMessageId: body.data?.whatsappMessageId,
      recipientCountryCode: split.countryCode,
    };
  } catch (err) {
    console.error('Message Central WhatsApp Now send error:', err instanceof Error ? err.message : String(err));
    return {
      configured: true,
      sent: false,
      message: 'Unable to reach Message Central WhatsApp Now right now. Please try again shortly.',
    };
  }
}

// ── Infobip Messaging Center (Primary: WhatsApp + optional SMS fallback) ──────
function getSafeInfobipBaseUrl(): string | null {
  const rawInput = (process.env['INFOBIP_BASE_URL'] || '').trim().replace(/\/+$/, '');
  if (!rawInput) return null;
  const candidate = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (isPrivateOrLocal) return null;
    // Allow official *.api.infobip.com / *.infobip.com hosts
    if (!host.endsWith('.infobip.com') && host !== 'api.infobip.com') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeInfobipRecipient(e164OrRaw: string, countryCode?: string): string | null {
  const normalized = normalizeWhatsAppNumber(e164OrRaw, countryCode);
  if (!normalized) return null;
  return normalized.slice(1); // Infobip expects digits without leading '+'
}

export function getInfobipStatus() {
  const baseUrl = getSafeInfobipBaseUrl();
  const rawBaseUrl = (process.env['INFOBIP_BASE_URL'] || '').trim();
  const apiKey = (process.env['INFOBIP_API_KEY'] || '').trim();
  const whatsappSender = (process.env['INFOBIP_WHATSAPP_SENDER'] || '').trim().replace(/^\+/, '');
  const rawSmsSender = (process.env['INFOBIP_SMS_SENDER'] || '').trim();
  const smsSender = /^\+?\d[\d\s-]*$/.test(rawSmsSender) ? rawSmsSender.replace(/\D/g, '') : rawSmsSender;
  const templateName = (process.env['INFOBIP_WHATSAPP_TEMPLATE_NAME'] || '').trim();
  const templateLanguage = (process.env['INFOBIP_WHATSAPP_TEMPLATE_LANGUAGE'] || 'en').trim() || 'en';

  const whatsappConfigured = Boolean(baseUrl && apiKey && whatsappSender);
  const smsConfigured = Boolean(baseUrl && apiKey && smsSender);
  const configured = Boolean(baseUrl && apiKey && (smsSender || whatsappSender));

  const missingEnv: string[] = [];
  if (!baseUrl) {
    missingEnv.push(
      rawBaseUrl ? 'INFOBIP_BASE_URL (must be your HTTPS *.api.infobip.com URL)' : 'INFOBIP_BASE_URL',
    );
  }
  if (!apiKey) missingEnv.push('INFOBIP_API_KEY');
  if (!smsSender && !whatsappSender) {
    missingEnv.push('INFOBIP_SMS_SENDER (or INFOBIP_WHATSAPP_SENDER)');
  }

  let senderRegionHint: string | null = null;
  const numericSenderForHint = /^\d+$/.test(smsSender) ? smsSender : whatsappSender;
  if (numericSenderForHint) {
    const split = splitE164ForMessageCentral(`+${numericSenderForHint.replace(/\D/g, '')}`);
    if (split?.countryCode === '233') senderRegionHint = 'Ghana (+233)';
    else if (split?.countryCode === '44') senderRegionHint = 'UK (+44)';
    else if (split?.countryCode === '971') senderRegionHint = 'UAE (+971)';
    else if (split?.countryCode === '1') senderRegionHint = 'US/Canada (+1)';
    else if (split) senderRegionHint = `+${split.countryCode}`;
  }

  return {
    provider: 'INFOBIP' as const,
    configured,
    whatsappConfigured,
    smsConfigured,
    baseUrl,
    whatsappSender,
    smsSender,
    templateName,
    templateLanguage,
    senderRegionHint,
    missingEnv,
  };
}

export async function sendOtpViaInfobip(params: {
  whatsappNumber: string;
  countryCode?: string;
  otpCode: string;
  expiresInMinutes?: number;
  channels?: { sms: boolean; whatsapp: boolean };
}): Promise<{
  configured: boolean;
  sent: boolean;
  channelUsed?: 'WHATSAPP' | 'SMS';
  messageId?: string;
  recipientCountryCode?: string;
  message?: string;
}> {
  const allowSms = params.channels?.sms ?? true;
  const allowWhatsApp = params.channels?.whatsapp ?? true;
  if (!allowSms && !allowWhatsApp) {
    return {
      configured: false,
      sent: false,
      message: 'SMS and WhatsApp verification are currently paused by the administrator.',
    };
  }

  const status = getInfobipStatus();
  const apiKey = (process.env['INFOBIP_API_KEY'] || '').trim();
  if (!status.configured || !status.baseUrl || !apiKey) {
    return {
      configured: false,
      sent: false,
      message: `Infobip messaging is not configured yet. Add ${status.missingEnv.join(', ')} in your server environment variables (from portal.infobip.com).`,
    };
  }

  const normalizedE164 = normalizeWhatsAppNumber(params.whatsappNumber, params.countryCode);
  const recipientDigits = normalizeInfobipRecipient(params.whatsappNumber, params.countryCode);
  if (!normalizedE164 || !recipientDigits) {
    return {
      configured: true,
      sent: false,
      message: 'Please enter a valid Ghanaian (+233) or international phone number.',
    };
  }

  const split = splitE164ForMessageCentral(normalizedE164, params.countryCode);
  const expires = params.expiresInMinutes ?? 10;
  const textBody = `Your Dwadie Ghana verification code is ${params.otpCode}. It expires in ${expires} minutes.`;
  const authHeader = `App ${apiKey}`;

  let lastErrorMsg = '';

  // 1. Primary: Infobip SMS API (when SMS channel is enabled)
  if (allowSms && status.smsConfigured && status.smsSender) {
    try {
      const res = await fetch(`${status.baseUrl}/sms/2/text/advanced`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          messages: [
            {
              from: status.smsSender,
              destinations: [{ to: recipientDigits }],
              text: textBody,
            },
          ],
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ messageId?: string; status?: { groupName?: string; name?: string; description?: string } }>;
        requestError?: { serviceException?: { text?: string } };
      };

      const firstMsg = body.messages?.[0];
      const msgStatusGroup = firstMsg?.status?.groupName || '';
      const rejected = !res.ok || msgStatusGroup === 'REJECTED';

      if (!rejected) {
        return {
          configured: true,
          sent: true,
          channelUsed: 'SMS',
          messageId: firstMsg?.messageId,
          recipientCountryCode: split?.countryCode,
        };
      }

      const providerReason =
        firstMsg?.status?.description ||
        body.requestError?.serviceException?.text ||
        `HTTP ${res.status}`;
      console.error(`Infobip SMS send failed (HTTP ${res.status}): ${providerReason}`);
      lastErrorMsg =
        res.status === 401 || res.status === 403
          ? 'Infobip rejected the API key. Verify INFOBIP_API_KEY in your server environment variables.'
          : `Infobip SMS delivery failed: ${providerReason}`;
    } catch (err) {
      console.error('Infobip SMS request error:', err instanceof Error ? err.message : String(err));
      lastErrorMsg = 'Unable to reach Infobip SMS service right now.';
    }
  }

  // 2. Fallback (only if WhatsApp channel is enabled and SMS is disabled/unconfigured/fails): Infobip WhatsApp API
  if (allowWhatsApp && status.whatsappConfigured && status.whatsappSender) {
    const waSender = status.whatsappSender.replace(/\D/g, '');
    try {
      const useTemplate = Boolean(status.templateName);
      const endpoint = useTemplate
        ? `${status.baseUrl}/whatsapp/1/message/template`
        : `${status.baseUrl}/whatsapp/1/message/text`;

      const payload = useTemplate
        ? {
            messages: [
              {
                from: waSender,
                to: recipientDigits,
                content: {
                  templateName: status.templateName,
                  templateData: {
                    body: {
                      placeholders: [params.otpCode],
                    },
                  },
                  language: status.templateLanguage,
                },
              },
            ],
          }
        : {
            from: waSender,
            to: recipientDigits,
            content: {
              text: textBody,
            },
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => ({}))) as {
        messageId?: string;
        messages?: Array<{ messageId?: string; status?: { groupName?: string; name?: string; description?: string } }>;
        requestError?: { serviceException?: { text?: string; messageId?: string } };
      };

      const firstMsg = body.messages?.[0];
      const msgStatusGroup = firstMsg?.status?.groupName || '';
      const rejected = !res.ok || msgStatusGroup === 'REJECTED';

      if (!rejected) {
        return {
          configured: true,
          sent: true,
          channelUsed: 'WHATSAPP',
          messageId: firstMsg?.messageId || body.messageId,
          recipientCountryCode: split?.countryCode,
        };
      }

      const providerReason =
        firstMsg?.status?.description ||
        body.requestError?.serviceException?.text ||
        `HTTP ${res.status}`;
      console.error(`Infobip WhatsApp fallback send failed (HTTP ${res.status}): ${providerReason}`);
      lastErrorMsg =
        res.status === 401 || res.status === 403
          ? 'Infobip rejected the API key. Copy an active API key with SMS permissions from portal.infobip.com and update INFOBIP_API_KEY in your server environment variables.'
          : `Infobip delivery failed: ${providerReason}`;
    } catch (err) {
      console.error('Infobip WhatsApp request error:', err instanceof Error ? err.message : String(err));
      if (!lastErrorMsg) {
        lastErrorMsg = 'Unable to reach Infobip messaging service right now.';
      }
    }
  }

  return {
    configured: true,
    sent: false,
    recipientCountryCode: split?.countryCode,
    message: lastErrorMsg || 'Could not deliver the verification code via Infobip right now. Please try again shortly.',
  };
}

export function getWhatsAppOtpProviderStatus() {
  const infobip = getInfobipStatus();
  const novu = getNovuStatus();

  if (infobip.configured) {
    return {
      provider: 'INFOBIP' as const,
      configured: true,
      infobipConfigured: true,
      smsFallbackConfigured: infobip.smsConfigured,
      whatsappConfigured: infobip.whatsappConfigured,
      novuConfigured: novu.configured,
      messageCentralConfigured: false,
      senderConfigured: true,
      senderRegionHint: infobip.senderRegionHint,
      supportedRecipients: 'Ghana (+233) & international numbers',
      workflowId: infobip.templateName || 'infobip-otp',
      missingEnv: [] as string[],
    };
  }

  if (novu.configured) {
    return {
      provider: 'NOVU' as const,
      configured: true,
      infobipConfigured: false,
      smsFallbackConfigured: false,
      whatsappConfigured: true,
      novuConfigured: true,
      messageCentralConfigured: false,
      senderConfigured: true,
      senderRegionHint: null,
      supportedRecipients: 'Ghana (+233) & international numbers',
      workflowId: novu.workflowId,
      missingEnv: [] as string[],
    };
  }

  return {
    provider: 'INFOBIP' as const,
    configured: false,
    infobipConfigured: false,
    smsFallbackConfigured: false,
    whatsappConfigured: false,
    novuConfigured: false,
    messageCentralConfigured: false,
    senderConfigured: Boolean(infobip.whatsappSender || infobip.smsSender),
    senderRegionHint: infobip.senderRegionHint,
    supportedRecipients: 'Ghana (+233) & international numbers',
    workflowId: infobip.templateName || 'infobip-otp',
    missingEnv: infobip.missingEnv,
  };
}

function getSafeNovuBaseUrl(): string {
  const raw = (process.env['NOVU_API_URL'] || 'https://api.novu.co').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return 'https://api.novu.co';
    const host = parsed.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (isPrivateOrLocal) return 'https://api.novu.co';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return 'https://api.novu.co';
  }
}

export function getNovuStatus() {
  const apiKey = (process.env['NOVU_API_KEY'] || '').trim();
  const workflowId = (process.env['NOVU_WORKFLOW_ID'] || 'whatsapp-otp').trim() || 'whatsapp-otp';
  const apiUrl = getSafeNovuBaseUrl();
  const configured = Boolean(apiKey);
  return {
    provider: 'NOVU' as const,
    configured,
    workflowId,
    apiUrl,
    missingEnv: configured ? [] : ['NOVU_API_KEY'],
  };
}

export async function sendWhatsAppOtpViaNovu(params: {
  subscriberId: string;
  whatsappNumber: string;
  email: string;
  fullName: string;
  otpCode: string;
  expiresInMinutes: number;
}): Promise<{ configured: boolean; sent: boolean; transactionId?: string; message?: string }> {
  const cfg = getNovuStatus();
  const apiKey = (process.env['NOVU_API_KEY'] || '').trim();
  if (!cfg.configured || !apiKey) {
    return {
      configured: false,
      sent: false,
      message: 'WhatsApp verification delivery via Novu is not configured yet. Add NOVU_API_KEY (and optional NOVU_WORKFLOW_ID) in your server environment variables.',
    };
  }

  const messageText = `Your Dwadie Ghana verification code is ${params.otpCode}. It expires in ${params.expiresInMinutes} minutes.`;
  const firstName = params.fullName.trim().split(/\s+/)[0] || params.fullName.trim() || 'Customer';

  try {
    const response = await fetch(`${cfg.apiUrl}/v1/events/trigger`, {
      method: 'POST',
      headers: {
        Authorization: `ApiKey ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: cfg.workflowId,
        to: {
          subscriberId: params.subscriberId,
          phone: params.whatsappNumber,
          email: params.email,
          firstName,
        },
        payload: {
          otpCode: params.otpCode,
          expiresInMinutes: params.expiresInMinutes,
          whatsappNumber: params.whatsappNumber,
          appName: 'Dwadie Ghana',
          channel: 'whatsapp',
        },
        overrides: {
          whatsapp: {
            text: messageText,
          },
          sms: {
            body: messageText,
          },
        },
      }),
    });

    if (!response.ok) {
      console.error(`Novu trigger failed with HTTP ${response.status}`);
      return {
        configured: true,
        sent: false,
        message: 'Could not deliver the verification code via Novu right now. Please confirm your NOVU_WORKFLOW_ID and WhatsApp integration are active.',
      };
    }

    const body = (await response.json().catch(() => ({}))) as {
      data?: { transactionId?: string; acknowledged?: boolean };
    };

    return {
      configured: true,
      sent: true,
      transactionId: body.data?.transactionId,
    };
  } catch (err) {
    console.error('Novu request error:', err instanceof Error ? err.message : String(err));
    return {
      configured: true,
      sent: false,
      message: 'Unable to reach Novu right now. Please try again shortly.',
    };
  }
}

