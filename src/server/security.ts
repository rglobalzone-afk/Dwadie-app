import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  users,
  adminAccounts,
  customerProfiles,
  traderProfiles,
  idSequences,
  auditEvents,
} from '../db/schema.ts';
import { loadTraderByUserIdSafe } from '../db/ensureSchema.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  return process.env['SESSION_SECRET'] || EPHEMERAL_SECRET;
}

export const SESSION_COOKIE_NAME = 'dwadie_session';

export interface SessionPayload {
  userId: string;
  role: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlHours = 12): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const data = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expected = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const pairs = header.split(';');
  for (const p of pairs) {
    const idx = p.indexOf('=');
    if (idx === -1) continue;
    const k = p.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(p.slice(idx + 1).trim());
  }
  return null;
}

function isHttpsRequest(req?: Request): boolean {
  if (req) {
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
    if (req.secure) return true;
    const host = req.headers.host || '';
    if (host.includes('localhost') || host.startsWith('127.0.0.1')) return false;
  }
  return process.env['NODE_ENV'] === 'production';
}

function formatSessionCookie(value: string, secure: boolean, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    `SameSite=${secure ? 'None' : 'Lax'}`,
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.append('Set-Cookie', formatSessionCookie(token, secure, 12 * 60 * 60));
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.append('Set-Cookie', formatSessionCookie('', secure, 0));
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(plain, hash);
}

export async function hashPin(pin: string): Promise<string> {
  const mac = crypto.createHmac('sha256', getSessionSecret()).update(`pin:${pin.trim()}`).digest('hex');
  return `hmac:${mac}`;
}

export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !pin) return false;
  const cleanPin = pin.trim();
  let candidate: string;
  if (storedHash.startsWith('hmac:')) {
    candidate = `hmac:${crypto.createHmac('sha256', getSessionSecret()).update(`pin:${cleanPin}`).digest('hex')}`;
  } else {
    // Legacy plain SHA-256 hash compatibility for pre-existing orders
    candidate = crypto.createHash('sha256').update(cleanPin).digest('hex');
  }
  const a = Buffer.from(candidate);
  const b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isAllowedOriginHeader(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser / native mobile clients
  const normalized = originHeader.trim().toLowerCase();
  if (
    normalized === 'capacitor://localhost' ||
    normalized === 'ionic://localhost' ||
    normalized === 'https://localhost' ||
    normalized === 'http://localhost'
  ) {
    return true;
  }
  try {
    const parsed = new URL(originHeader);
    const originHost = parsed.host.toLowerCase();
    const expectedHosts = (hostHeader || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (expectedHosts.includes(originHost)) return true;

    const appUrlRaw = (process.env['APP_URL'] || '').trim();
    if (appUrlRaw && appUrlRaw !== 'MY_APP_URL' && /^https?:\/\//i.test(appUrlRaw)) {
      try {
        if (new URL(appUrlRaw).origin.toLowerCase() === parsed.origin.toLowerCase()) {
          return true;
        }
      } catch {
        // Ignore malformed APP_URL
      }
    }

    const extraAllowed = (process.env['ALLOWED_ORIGINS'] || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (extraAllowed.includes(parsed.origin.toLowerCase())) return true;
    return false;
  } catch {
    return false;
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) rateBuckets.delete(key);
  }
}, 60_000).unref?.();

export function createRateLimiter(options: {
  keyPrefix: string;
  windowMs: number;
  max: number;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    if (existing.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: options.message || 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

export function checkInMemoryAttemptLimit(key: string, maxAttempts: number, windowMs: number): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) return { allowed: true };
  if (bucket.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

export function recordInMemoryFailure(key: string, windowMs: number): void {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    bucket.count += 1;
  }
}

export function clearInMemoryFailures(key: string): void {
  rateBuckets.delete(key);
}

export interface AuthenticatedActor {
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  whatsappNumber: string | null;
  whatsappVerified: boolean;
  avatarUrl: string | null;
  role: string;
  status: string;
  adminAccount: {
    id: string;
    staffCode: string;
    adminRole: string;
    assignedRegionId: string | null;
    assignedFacilityType: string | null;
    assignedFacilityId: string | null;
    referralCode: string | null;
    active: boolean;
  } | null;
  customerProfile: {
    id: string;
    marketId: string;
    countryId: string | null;
    regionId: string | null;
    cityId: string | null;
    areaId: string | null;
    streetAddress: string | null;
    ghanaPostGps: string | null;
    gpsLat: number | null;
    gpsLng: number | null;
    defaultDeliveryPointId: string | null;
    locationCovered: boolean;
    isActivated: boolean;
    referralCode: string;
  } | null;
  traderProfile: {
    id: string;
    marketId: string;
    regionId: string | null;
    pickupTag: string | null;
    marketLocation: string;
    marketCorner: string;
    businessName: string;
    verificationStatus: string;
    subscriptionStatus: string;
    trialEndsAt: Date | null;
    referralCode: string;
    isLive: boolean;
  } | null;
}

export interface AuthRequest extends Request {
  actor?: AuthenticatedActor;
}

export async function loadActorByUserId(userId: string): Promise<AuthenticatedActor | null> {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      phone: users.phone,
      whatsappNumber: users.whatsappNumber,
      whatsappVerified: users.whatsappVerified,
      avatarUrl: users.avatarUrl,
      role: users.role,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return null;

  const isAdminRole =
    user.role === 'MAIN_HEAD_ADMIN' ||
    user.role === 'REGIONAL_MANAGER' ||
    user.role === 'COLLECTION_POINT_ADMIN' ||
    user.role === 'DELIVERY_POINT_ADMIN';

  const [admin] = isAdminRole
    ? await db
        .select({
          id: adminAccounts.id,
          staffCode: adminAccounts.staffCode,
          adminRole: adminAccounts.adminRole,
          assignedRegionId: adminAccounts.assignedRegionId,
          assignedFacilityType: adminAccounts.assignedFacilityType,
          assignedFacilityId: adminAccounts.assignedFacilityId,
          referralCode: adminAccounts.referralCode,
          active: adminAccounts.active,
        })
        .from(adminAccounts)
        .where(eq(adminAccounts.userId, user.id))
        .limit(1)
    : [undefined];

  const [customer] =
    user.role === 'CUSTOMER'
      ? await db
          .select({
            id: customerProfiles.id,
            marketId: customerProfiles.marketId,
            countryId: customerProfiles.countryId,
            regionId: customerProfiles.regionId,
            cityId: customerProfiles.cityId,
            areaId: customerProfiles.areaId,
            streetAddress: customerProfiles.streetAddress,
            ghanaPostGps: customerProfiles.ghanaPostGps,
            gpsLat: customerProfiles.gpsLat,
            gpsLng: customerProfiles.gpsLng,
            defaultDeliveryPointId: customerProfiles.defaultDeliveryPointId,
            locationCovered: customerProfiles.locationCovered,
            isActivated: customerProfiles.isActivated,
            referralCode: customerProfiles.referralCode,
          })
          .from(customerProfiles)
          .where(eq(customerProfiles.userId, user.id))
          .limit(1)
      : [undefined];

  const trader = user.role === 'TRADER' ? await loadTraderByUserIdSafe(user.id) : null;

  return {
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    whatsappNumber: user.whatsappNumber ?? null,
    whatsappVerified: Boolean(user.whatsappVerified),
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    adminAccount: admin
      ? {
          id: admin.id,
          staffCode: admin.staffCode,
          adminRole: admin.adminRole,
          assignedRegionId: admin.assignedRegionId ?? null,
          assignedFacilityType: admin.assignedFacilityType,
          assignedFacilityId: admin.assignedFacilityId,
          referralCode: admin.referralCode ?? null,
          active: admin.active,
        }
      : null,
    customerProfile: customer
      ? {
          id: customer.id,
          marketId: customer.marketId,
          countryId: customer.countryId,
          regionId: customer.regionId,
          cityId: customer.cityId,
          areaId: customer.areaId,
          streetAddress: customer.streetAddress,
          ghanaPostGps: customer.ghanaPostGps ?? null,
          gpsLat: customer.gpsLat ?? null,
          gpsLng: customer.gpsLng ?? null,
          defaultDeliveryPointId: customer.defaultDeliveryPointId,
          locationCovered: customer.locationCovered,
          isActivated: customer.isActivated,
          referralCode: customer.referralCode,
        }
      : null,
    traderProfile: trader
      ? {
          id: trader.id,
          marketId: trader.marketId,
          regionId: trader.regionId ?? null,
          pickupTag: trader.pickupTag ?? null,
          marketLocation: trader.marketLocation ?? '',
          marketCorner: trader.marketCorner ?? '',
          businessName: trader.businessName,
          verificationStatus: trader.verificationStatus,
          subscriptionStatus: trader.subscriptionStatus,
          trialEndsAt: trader.trialEndsAt,
          referralCode: trader.referralCode,
          isLive: trader.isLive,
        }
      : null,
  };
}

export async function resolveActorFromRequest(req: Request): Promise<AuthenticatedActor | null> {
  // 1. Check signed HttpOnly cookie first (used by /admin/login, /ops/login, and email/password users)
  const cookieToken = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    const payload = verifySessionToken(cookieToken);
    if (payload) {
      const actor = await loadActorByUserId(payload.userId);
      if (actor && actor.status === 'ACTIVE') return actor;
    }
  }

  // 2. Check Authorization Bearer header (signed server session token OR Firebase ID token)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      // First try verifying our own HMAC-signed session token (handles cross-site iframe cookie blocking)
      const sessionPayload = verifySessionToken(token);
      if (sessionPayload) {
        const actor = await loadActorByUserId(sessionPayload.userId);
        if (actor && actor.status === 'ACTIVE') return actor;
      }

      // Fall back to Firebase ID token verification for Google sign-in
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.firebaseUid, decoded.uid))
          .limit(1);
        if (user) {
          const actor = await loadActorByUserId(user.id);
          if (actor && actor.status === 'ACTIVE') return actor;
        }
        if (decoded.email) {
          const [byEmail] = await db
            .select()
            .from(users)
            .where(eq(users.email, decoded.email.toLowerCase()))
            .limit(1);
          if (byEmail) {
            if (!byEmail.firebaseUid) {
              await db
                .update(users)
                .set({ firebaseUid: decoded.uid, updatedAt: new Date() })
                .where(eq(users.id, byEmail.id));
            }
            const actor = await loadActorByUserId(byEmail.id);
            if (actor && actor.status === 'ACTIVE') return actor;
          }
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const actor = await resolveActorFromRequest(req);
  if (!actor) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.actor = actor;
  next();
}

export function requireRoles(...roles: string[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const actor = await resolveActorFromRequest(req);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(actor.role)) {
      res.status(403).json({ error: 'Access denied for this role.' });
      return;
    }
    if (
      (actor.role === 'MAIN_HEAD_ADMIN' ||
        actor.role === 'REGIONAL_MANAGER' ||
        actor.role === 'COLLECTION_POINT_ADMIN' ||
        actor.role === 'DELIVERY_POINT_ADMIN') &&
      (!actor.adminAccount || !actor.adminAccount.active)
    ) {
      res.status(403).json({ error: 'Administrator account is inactive.' });
      return;
    }
    req.actor = actor;
    next();
  };
}

export async function nextSequence(key: string): Promise<number> {
  const res = await db
    .insert(idSequences)
    .values({ key, currentValue: 1 })
    .onConflictDoUpdate({
      target: idSequences.key,
      set: { currentValue: sql`${idSequences.currentValue} + 1` },
    })
    .returning({ currentValue: idSequences.currentValue });
  return res[0].currentValue;
}

export async function generateCustomerMarketId(name: string): Promise<string> {
  const seq = await nextSequence('customer_market_id');
  const initials = (name || 'CU')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 2)
    .padEnd(2, 'X');
  const blockA = String(Math.floor((seq - 1) / 99) + 1).padStart(3, '0');
  const blockB = String(((seq - 1) % 99) + 1).padStart(2, '0');
  return `CN-${blockA}-${blockB}-${initials}`;
}

export async function generateTraderMarketId(businessName: string): Promise<string> {
  const seq = await nextSequence('trader_market_id');
  const initials = (businessName || 'TR')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 2)
    .padEnd(2, 'X');
  const blockA = String(Math.floor((seq - 1) / 99) + 1).padStart(3, '0');
  const blockB = String(((seq - 1) % 99) + 1).padStart(2, '0');
  return `TR-${blockA}-${blockB}-${initials}`;
}

export function computeTraderInitials(name: string): string {
  const words = (name || '').trim().split(/\s+/).filter((w) => /[a-zA-Z]/.test(w));
  if (words.length >= 2) {
    const a = words[0].replace(/[^a-zA-Z]/g, '')[0] || 'T';
    const b = words[1].replace(/[^a-zA-Z]/g, '')[0] || 'R';
    return `${a}${b}`.toUpperCase();
  }
  const letters = (name || 'TR').replace(/[^a-zA-Z]/g, '').toUpperCase();
  return (letters.slice(0, 2) || 'TR').padEnd(2, 'X');
}

export function computeLocationCode(marketLocation: string): string {
  const cleaned = (marketLocation || '').trim().toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ');
  const knownCodes: Record<string, string> = {
    mokola: 'MK',
    makola: 'MK',
    kejetia: 'KJ',
    madina: 'MD',
    kaneshie: 'KN',
    circle: 'CR',
    agbogbloshie: 'AG',
    tudu: 'TD',
    kantamanto: 'KM',
    kasoa: 'KS',
    osu: 'OS',
    tema: 'TM',
    nima: 'NM',
    spintex: 'SP',
    techiman: 'TC',
    tamale: 'TL',
    takoradi: 'TK',
    'cape coast': 'CC',
    kumasi: 'KS',
    accra: 'AC',
    'east legon': 'EL',
    lapaz: 'LP',
    adenta: 'AD',
  };
  if (knownCodes[cleaned]) return knownCodes[cleaned];
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const word = (words[0] || 'MK').toUpperCase();
  const restConsonant = word.slice(1).replace(/[AEIOU]/g, '')[0];
  if (restConsonant) return `${word[0]}${restConsonant}`;
  return word.slice(0, 2).padEnd(2, 'X');
}

export async function generateTraderPickupTag(businessName: string, marketLocation: string): Promise<string> {
  const locKey =
    marketLocation
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'default';
  const seq = await nextSequence(`trader_loc_${locKey}`);
  const initials = computeTraderInitials(businessName);
  const locCode = computeLocationCode(marketLocation);
  return `${initials}-${String(seq).padStart(2, '0')}-${locCode}`;
}

export async function generateReferralCode(prefix: 'CR' | 'TR'): Promise<string> {
  const seq = await nextSequence(`referral_${prefix}`);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${String(seq).padStart(3, '0')}-${rand}`;
}

export async function generateFacilityCode(
  kind: 'COL' | 'DLV',
  countryCode: string,
  cityCode: string,
  areaCode: string,
): Promise<string> {
  const seqKey = `facility_${kind}_${countryCode}_${cityCode}_${areaCode}`;
  const seq = await nextSequence(seqKey);
  return `${kind}-${countryCode.toUpperCase()}-${cityCode.toUpperCase()}-${areaCode.toUpperCase()}-${String(seq).padStart(3, '0')}`;
}

export async function generateRef(prefix: string): Promise<string> {
  const seq = await nextSequence(`ref_${prefix}`);
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
}

export async function logAuditEvent(input: {
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  facilityCode?: string | null;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string | null;
}): Promise<void> {
  try {
    await db.insert(auditEvents).values({
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail ?? null,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      facilityCode: input.facilityCode ?? null,
      previousValue: input.previousValue ?? null,
      newValue: input.newValue ?? null,
      reason: input.reason ?? null,
    });
  } catch (err) {
    console.error('Failed to write audit event:', err);
  }
}
