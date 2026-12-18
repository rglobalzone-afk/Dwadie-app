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

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
  });
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  return bcrypt.compare(plain, hash);
}

export async function hashPin(pin: string): Promise<string> {
  return crypto.createHash('sha256').update(pin).digest('hex');
}

export interface AuthenticatedActor {
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: string;
  status: string;
  adminAccount: {
    id: string;
    staffCode: string;
    adminRole: string;
    assignedFacilityType: string | null;
    assignedFacilityId: string | null;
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
    defaultDeliveryPointId: string | null;
    locationCovered: boolean;
    isActivated: boolean;
    referralCode: string;
  } | null;
  traderProfile: {
    id: string;
    marketId: string;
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
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;

  const [admin] = await db.select().from(adminAccounts).where(eq(adminAccounts.userId, user.id)).limit(1);
  const [customer] = await db.select().from(customerProfiles).where(eq(customerProfiles.userId, user.id)).limit(1);
  const [trader] = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, user.id)).limit(1);

  return {
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    adminAccount: admin
      ? {
          id: admin.id,
          staffCode: admin.staffCode,
          adminRole: admin.adminRole,
          assignedFacilityType: admin.assignedFacilityType,
          assignedFacilityId: admin.assignedFacilityId,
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
      if (actor && actor.status !== 'SUSPENDED') return actor;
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
        if (actor && actor.status !== 'SUSPENDED') return actor;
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
          if (actor && actor.status !== 'SUSPENDED') return actor;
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
            if (actor && actor.status !== 'SUSPENDED') return actor;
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
