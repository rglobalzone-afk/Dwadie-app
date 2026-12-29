import type { Express, Response } from 'express';
import { and, asc, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  adminAccounts,
  cashDepositRequests,
  collectionCentres,
  customerProfiles,
  deliveryPoints,
  ledgerEntries,
  notifications,
  regionalIssueReports,
  regions,
  traderProfiles,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  hashPassword,
  logAuditEvent,
  nextSequence,
  requireRoles,
} from './security.ts';

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'execute'>;

export const TRADER_WALLET_LEDGER_CATEGORIES = [
  'TRADER_WALLET_TOPUP',
  'TRADER_WALLET_SPEND',
  'TRADER_WALLET_REFUND',
] as const;

export async function getTraderWalletBalance(traderId: string, executor: DbExecutor = db): Promise<number> {
  const rows = await executor
    .select({
      balance: sql<string>`COALESCE(SUM(CASE WHEN ${ledgerEntries.direction} = 'CREDIT' THEN ${ledgerEntries.amount}::numeric ELSE -${ledgerEntries.amount}::numeric END), 0)::text`,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.traderId, traderId),
        inArray(ledgerEntries.category, [...TRADER_WALLET_LEDGER_CATEGORIES]),
      ),
    );
  const val = Number(rows[0]?.balance ?? '0');
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

interface Deps {
  getCustomerWalletBalance: (customerId: string, executor?: DbExecutor) => Promise<number>;
  getSettings: () => Promise<{ currencyCode: string; currencySymbol: string; brandName: string }>;
  generateRef: (prefix: string) => Promise<string>;
  handleRouteError: (res: Response, err: unknown, fallback: string) => void;
  invalidateLocationsCache: () => void;
}

const uuidSchema = z.string().uuid();

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

async function insertNotificationsBatch(
  userIds: string[],
  payload: { title: string; message: string; linkPath: string; channel?: string },
  executor: DbExecutor = db,
): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  await executor.insert(notifications).values(
    uniqueIds.map((userId) => ({
      userId,
      title: payload.title,
      message: payload.message,
      channel: payload.channel ?? 'IN_APP',
      linkPath: payload.linkPath,
    })),
  );
}

async function getHeadAdminUserIds(executor: DbExecutor = db): Promise<string[]> {
  const rows = await executor
    .select({ userId: adminAccounts.userId })
    .from(adminAccounts)
    .where(and(eq(adminAccounts.adminRole, 'MAIN_HEAD_ADMIN'), eq(adminAccounts.active, true)));
  return rows.map((r) => r.userId);
}

async function getRegionalManagerUserIds(regionId: string, executor: DbExecutor = db): Promise<string[]> {
  const rows = await executor
    .select({ userId: adminAccounts.userId })
    .from(adminAccounts)
    .where(
      and(
        eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'),
        eq(adminAccounts.assignedRegionId, regionId),
        eq(adminAccounts.active, true),
      ),
    );
  return rows.map((r) => r.userId);
}

async function getFacilityAdminUserIds(
  facilityType: 'DELIVERY_POINT' | 'COLLECTION_CENTRE',
  facilityId: string,
  executor: DbExecutor = db,
): Promise<string[]> {
  const expectedRole = facilityType === 'DELIVERY_POINT' ? 'DELIVERY_POINT_ADMIN' : 'COLLECTION_POINT_ADMIN';
  const rows = await executor
    .select({ userId: adminAccounts.userId })
    .from(adminAccounts)
    .where(
      and(
        eq(adminAccounts.adminRole, expectedRole),
        eq(adminAccounts.assignedFacilityType, facilityType),
        eq(adminAccounts.assignedFacilityId, facilityId),
        eq(adminAccounts.active, true),
      ),
    );
  return rows.map((r) => r.userId);
}

async function enrichDepositRequests(rows: Array<typeof cashDepositRequests.$inferSelect>) {
  if (rows.length === 0) return [];
  const userIds = Array.from(new Set(rows.map((r) => r.userId)));
  const regionIds = Array.from(new Set(rows.map((r) => r.regionId)));
  const customerIds = Array.from(new Set(rows.map((r) => r.customerId).filter((v): v is string => Boolean(v))));
  const traderIds = Array.from(new Set(rows.map((r) => r.traderId).filter((v): v is string => Boolean(v))));

  const [userRows, regionRows, custRows, tradRows] = await Promise.all([
    userIds.length
      ? db
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            phone: users.phone,
            whatsappNumber: users.whatsappNumber,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
    regionIds.length
      ? db.select({ id: regions.id, name: regions.name, code: regions.code }).from(regions).where(inArray(regions.id, regionIds))
      : Promise.resolve([]),
    customerIds.length
      ? db
          .select({ id: customerProfiles.id, marketId: customerProfiles.marketId })
          .from(customerProfiles)
          .where(inArray(customerProfiles.id, customerIds))
      : Promise.resolve([]),
    traderIds.length
      ? db
          .select({ id: traderProfiles.id, marketId: traderProfiles.marketId, businessName: traderProfiles.businessName })
          .from(traderProfiles)
          .where(inArray(traderProfiles.id, traderIds))
      : Promise.resolve([]),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const regionMap = new Map(regionRows.map((r) => [r.id, r]));
  const custMap = new Map(custRows.map((c) => [c.id, c]));
  const tradMap = new Map(tradRows.map((t) => [t.id, t]));

  return rows.map((r) => {
    const u = userMap.get(r.userId);
    const reg = regionMap.get(r.regionId);
    const cust = r.customerId ? custMap.get(r.customerId) : undefined;
    const trad = r.traderId ? tradMap.get(r.traderId) : undefined;
    return {
      ...r,
      accountHolderName: r.accountType === 'TRADER' ? trad?.businessName || u?.fullName || 'Trader' : u?.fullName || 'Customer',
      accountContactName: u?.fullName || '',
      accountContactPhone: u?.whatsappNumber || u?.phone || '',
      marketId: r.accountType === 'TRADER' ? trad?.marketId || '' : cust?.marketId || '',
      regionName: reg?.name || '',
      regionCode: reg?.code || '',
    };
  });
}

export function registerRegionalCashRoutes(app: Express, deps: Deps) {
  const { getCustomerWalletBalance, getSettings, generateRef, handleRouteError, invalidateLocationsCache } = deps;

  // ── 1. Public/Authenticated Active Cash Deposit Centres (by optional regionId) ──
  app.get('/api/cash-deposits/centres', async (req, res) => {
    try {
      const regionIdRaw = typeof req.query.regionId === 'string' && req.query.regionId.trim() ? req.query.regionId.trim() : null;
      if (regionIdRaw && !uuidSchema.safeParse(regionIdRaw).success) {
        res.status(400).json({ error: 'Invalid region ID.' });
        return;
      }

      const [allRegions, dps, ccs] = await Promise.all([
        db.select().from(regions).where(eq(regions.active, true)).orderBy(asc(regions.name)),
        db
          .select()
          .from(deliveryPoints)
          .where(
            and(
              eq(deliveryPoints.active, true),
              eq(deliveryPoints.cashCollectionEnabled, true),
              eq(deliveryPoints.establishmentStatus, 'OPERATIONAL'),
              ...(regionIdRaw ? [eq(deliveryPoints.regionId, regionIdRaw)] : []),
            ),
          )
          .orderBy(asc(deliveryPoints.name)),
        db
          .select()
          .from(collectionCentres)
          .where(
            and(
              eq(collectionCentres.active, true),
              eq(collectionCentres.cashCollectionEnabled, true),
              eq(collectionCentres.establishmentStatus, 'OPERATIONAL'),
              ...(regionIdRaw ? [eq(collectionCentres.regionId, regionIdRaw)] : []),
            ),
          )
          .orderBy(asc(collectionCentres.name)),
      ]);

      const regionMap = new Map(allRegions.map((r) => [r.id, r]));
      const centres = [
        ...dps.map((d) => ({
          id: d.id,
          type: 'DELIVERY_POINT' as const,
          code: d.deliveryCode,
          name: d.name,
          regionId: d.regionId,
          regionName: regionMap.get(d.regionId)?.name ?? '',
          streetAddress: d.streetAddress,
          operatingHours: d.operatingHours,
          contactPhone: d.contactPhone || '',
          establishmentStatus: d.establishmentStatus,
          active: d.active,
        })),
        ...ccs.map((c) => ({
          id: c.id,
          type: 'COLLECTION_CENTRE' as const,
          code: c.collectionCode,
          name: c.name,
          regionId: c.regionId,
          regionName: regionMap.get(c.regionId)?.name ?? '',
          streetAddress: c.streetAddress,
          operatingHours: c.operatingHours,
          contactPhone: c.contactPhone || '',
          establishmentStatus: c.establishmentStatus,
          active: c.active,
        })),
      ].sort((a, b) => a.name.localeCompare(b.name));

      res.json({
        regions: allRegions.map((r) => ({ id: r.id, code: r.code, name: r.name })),
        centres,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load active cash deposit centres.');
    }
  });

  // ── 2. Customer & Trader: Fund My Wallet (View balance, requests & submit) ──
  app.get('/api/cash-deposits/my', requireRoles('CUSTOMER', 'TRADER'), async (req: AuthRequest, res) => {
    try {
      const actor = req.actor!;
      const settings = await getSettings();

      let walletBalance = 0;
      let defaultRegionId: string | null = null;
      if (actor.role === 'CUSTOMER' && actor.customerProfile) {
        walletBalance = await getCustomerWalletBalance(actor.customerProfile.id);
        defaultRegionId = actor.customerProfile.regionId ?? null;
      } else if (actor.role === 'TRADER' && actor.traderProfile) {
        walletBalance = await getTraderWalletBalance(actor.traderProfile.id);
        defaultRegionId = actor.traderProfile.regionId ?? null;
      }

      const rawRows = await db
        .select()
        .from(cashDepositRequests)
        .where(eq(cashDepositRequests.userId, actor.userId))
        .orderBy(desc(cashDepositRequests.createdAt))
        .limit(100);

      const requests = await enrichDepositRequests(rawRows);
      res.json({
        currencySymbol: settings.currencySymbol,
        currencyCode: settings.currencyCode,
        accountType: actor.role,
        walletBalance: walletBalance.toFixed(2),
        defaultRegionId,
        requests,
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load your cash deposit requests.');
    }
  });

  app.post('/api/cash-deposits/requests', requireRoles('CUSTOMER', 'TRADER'), async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        amount: z.coerce.number().finite().positive('Deposit amount must be greater than zero.').max(100_000, 'Maximum single cash deposit request is 100,000.'),
        facilityType: z.enum(['DELIVERY_POINT', 'COLLECTION_CENTRE']),
        facilityId: z.string().uuid('Select a valid Delivery Point or Collection Centre.'),
        customerNote: z.string().trim().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check your deposit details.' });
        return;
      }

      const actor = req.actor!;
      const amount = roundMoney(parsed.data.amount);
      if (amount < 1) {
        res.status(400).json({ error: 'Minimum cash deposit amount is 1.00.' });
        return;
      }

      if (actor.role === 'CUSTOMER' && !actor.customerProfile) {
        res.status(400).json({ error: 'Customer profile not initialized.' });
        return;
      }
      if (actor.role === 'TRADER' && !actor.traderProfile) {
        res.status(400).json({ error: 'Trader profile not initialized.' });
        return;
      }

      // Strictly verify the chosen centre is ACTIVE, OPERATIONAL, and accepts physical cash deposits
      let facilityName = '';
      let facilityCode = '';
      let facilityRegionId = '';

      if (parsed.data.facilityType === 'DELIVERY_POINT') {
        const [dp] = await db
          .select()
          .from(deliveryPoints)
          .where(eq(deliveryPoints.id, parsed.data.facilityId))
          .limit(1);
        if (!dp || !dp.active || !dp.cashCollectionEnabled || dp.establishmentStatus !== 'OPERATIONAL') {
          res.status(400).json({ error: 'This Delivery Point is not currently active for physical cash deposits. Please select an active centre.' });
          return;
        }
        facilityName = dp.name;
        facilityCode = dp.deliveryCode;
        facilityRegionId = dp.regionId;
      } else {
        const [cc] = await db
          .select()
          .from(collectionCentres)
          .where(eq(collectionCentres.id, parsed.data.facilityId))
          .limit(1);
        if (!cc || !cc.active || !cc.cashCollectionEnabled || cc.establishmentStatus !== 'OPERATIONAL') {
          res.status(400).json({ error: 'This Collection Centre is not currently active for physical cash deposits. Please select an active centre.' });
          return;
        }
        facilityName = cc.name;
        facilityCode = cc.collectionCode;
        facilityRegionId = cc.regionId;
      }

      const settings = await getSettings();
      const requestRef = await generateRef('DEP');
      const [created] = await db
        .insert(cashDepositRequests)
        .values({
          requestRef,
          accountType: actor.role,
          userId: actor.userId,
          customerId: actor.role === 'CUSTOMER' ? actor.customerProfile!.id : null,
          traderId: actor.role === 'TRADER' ? actor.traderProfile!.id : null,
          regionId: facilityRegionId,
          facilityType: parsed.data.facilityType,
          facilityId: parsed.data.facilityId,
          facilityName,
          facilityCode,
          requestedAmount: amount.toFixed(2),
          status: 'PENDING_CASH_COLLECTION',
          customerNote: parsed.data.customerNote,
        })
        .returning();

      const accountLabel = actor.role === 'TRADER' ? actor.traderProfile!.businessName : actor.fullName;
      const marketId = actor.role === 'TRADER' ? actor.traderProfile!.marketId : actor.customerProfile!.marketId;
      const amountLabel = `${settings.currencySymbol} ${amount.toFixed(2)}`;

      // Dispatch notifications to: selected centre admin(s), region's Regional Manager(s), and Head Admin(s)
      const [centreAdminIds, managerIds, headAdminIds] = await Promise.all([
        getFacilityAdminUserIds(parsed.data.facilityType, parsed.data.facilityId),
        getRegionalManagerUserIds(facilityRegionId),
        getHeadAdminUserIds(),
      ]);

      await Promise.all([
        insertNotificationsBatch(centreAdminIds, {
          title: `New cash deposit request (${requestRef})`,
          message: `${accountLabel} (${marketId}) requested ${amountLabel} physical cash deposit at ${facilityName}. Collect cash before confirming receipt.`,
          linkPath: '/ops',
        }),
        insertNotificationsBatch(managerIds, {
          title: `New regional deposit request (${requestRef})`,
          message: `${accountLabel} (${actor.role}) requested ${amountLabel} at ${facilityName}. Monitoring only until cash receipt is confirmed.`,
          linkPath: '/regional',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `New cash deposit request (${requestRef})`,
          message: `${accountLabel} (${actor.role}) requested ${amountLabel} at ${facilityName} (${facilityCode}).`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CASH_DEPOSIT_REQUEST_CREATED',
        entityType: 'cash_deposit_requests',
        entityId: requestRef,
        facilityCode,
        newValue: {
          accountType: actor.role,
          marketId,
          requestedAmount: amount.toFixed(2),
          facilityType: parsed.data.facilityType,
          facilityId: parsed.data.facilityId,
          regionId: facilityRegionId,
        },
      });

      const [enriched] = await enrichDepositRequests([created]);
      res.status(201).json({ request: enriched });
    } catch (err) {
      handleRouteError(res, err, 'Could not submit cash deposit request.');
    }
  });

  app.post('/api/cash-deposits/requests/:id/cancel', requireRoles('CUSTOMER', 'TRADER'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid deposit request ID.' });
        return;
      }
      const actor = req.actor!;
      const [updated] = await db
        .update(cashDepositRequests)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(
          and(
            eq(cashDepositRequests.id, idParsed.data),
            eq(cashDepositRequests.userId, actor.userId),
            eq(cashDepositRequests.status, 'PENDING_CASH_COLLECTION'),
          ),
        )
        .returning();

      if (!updated) {
        res.status(409).json({ error: 'Only your pending cash collection requests can be cancelled.' });
        return;
      }

      const [centreAdminIds, managerIds, headAdminIds] = await Promise.all([
        getFacilityAdminUserIds(updated.facilityType as 'DELIVERY_POINT' | 'COLLECTION_CENTRE', updated.facilityId),
        getRegionalManagerUserIds(updated.regionId),
        getHeadAdminUserIds(),
      ]);

      await Promise.all([
        insertNotificationsBatch([updated.userId], {
          title: `Deposit request cancelled (${updated.requestRef})`,
          message: `You cancelled your pending physical cash deposit request at ${updated.facilityName}.`,
          linkPath: updated.accountType === 'TRADER' ? '/trader' : '/wallet',
        }),
        insertNotificationsBatch(centreAdminIds, {
          title: `Deposit cancelled by user (${updated.requestRef})`,
          message: `${actor.fullName} cancelled pending request ${updated.requestRef} assigned to ${updated.facilityName}. Do not collect cash against this reference.`,
          linkPath: '/ops',
        }),
        insertNotificationsBatch(managerIds, {
          title: `Deposit cancelled (${updated.requestRef})`,
          message: `${actor.fullName} cancelled pending request ${updated.requestRef} at ${updated.facilityName}.`,
          linkPath: '/regional',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `Deposit cancelled (${updated.requestRef})`,
          message: `${actor.fullName} cancelled pending request ${updated.requestRef} at ${updated.facilityName}.`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CASH_DEPOSIT_REQUEST_CANCELLED',
        entityType: 'cash_deposit_requests',
        entityId: updated.requestRef,
        facilityCode: updated.facilityCode,
      });

      const [enriched] = await enrichDepositRequests([updated]);
      res.json({ request: enriched });
    } catch (err) {
      handleRouteError(res, err, 'Could not cancel deposit request.');
    }
  });

  // ── 3. Delivery Point Admin & Collection Centre Admin Cash Collection ───────
  app.get(
    '/api/ops/cash-deposits',
    requireRoles('DELIVERY_POINT_ADMIN', 'COLLECTION_POINT_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const admin = req.actor!.adminAccount!;
        const expectedType =
          admin.adminRole === 'DELIVERY_POINT_ADMIN' ? 'DELIVERY_POINT' : 'COLLECTION_CENTRE';

        if (!admin.assignedFacilityId || admin.assignedFacilityType !== expectedType) {
          res.status(403).json({ error: 'No matching facility is assigned to your administrator account.' });
          return;
        }

        const rawRows = await db
          .select()
          .from(cashDepositRequests)
          .where(
            and(
              eq(cashDepositRequests.facilityType, expectedType),
              eq(cashDepositRequests.facilityId, admin.assignedFacilityId),
            ),
          )
          .orderBy(desc(cashDepositRequests.createdAt))
          .limit(200);

        const requests = await enrichDepositRequests(rawRows);
        const summary = {
          pendingCollection: requests.filter((r) => r.status === 'PENDING_CASH_COLLECTION').length,
          awaitingApproval: requests.filter((r) => r.status === 'CASH_RECEIVED_AWAITING_APPROVAL').length,
          approved: requests.filter((r) => r.status === 'APPROVED').length,
          rejected: requests.filter((r) => r.status === 'REJECTED').length,
        };
        res.json({ facilityType: expectedType, facilityId: admin.assignedFacilityId, summary, requests });
      } catch (err) {
        handleRouteError(res, err, 'Failed to load facility cash deposit requests.');
      }
    },
  );

  app.post(
    '/api/ops/cash-deposits/:id/confirm-cash',
    requireRoles('DELIVERY_POINT_ADMIN', 'COLLECTION_POINT_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const idParsed = uuidSchema.safeParse(req.params.id);
        if (!idParsed.success) {
          res.status(400).json({ error: 'Invalid deposit request ID.' });
          return;
        }
        const schema = z.object({
          actualAmountReceived: z.coerce.number().finite().positive('Enter the actual physical cash amount received.').max(100_000),
          collectionRef: z.string().trim().max(80).optional().default(''),
          collectionNote: z.string().trim().max(400).optional().default(''),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid confirmation data.' });
          return;
        }

        const actor = req.actor!;
        const admin = actor.adminAccount!;
        const expectedType =
          admin.adminRole === 'DELIVERY_POINT_ADMIN' ? 'DELIVERY_POINT' : 'COLLECTION_CENTRE';
        const actual = roundMoney(parsed.data.actualAmountReceived);

        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(cashDepositRequests)
            .where(eq(cashDepositRequests.id, idParsed.data))
            .for('update')
            .limit(1);

          if (!row) {
            throw Object.assign(new Error('Deposit request not found.'), { statusCode: 404 });
          }
          if (row.facilityType !== expectedType || row.facilityId !== admin.assignedFacilityId) {
            throw Object.assign(new Error('You can only confirm physical cash for requests assigned to your own centre.'), { statusCode: 403 });
          }
          if (row.status !== 'PENDING_CASH_COLLECTION') {
            throw Object.assign(new Error(`This request is already in status ${row.status}.`), { statusCode: 409 });
          }

          const requested = roundMoney(Number(row.requestedAmount));
          const hasDiscrepancy = Math.abs(actual - requested) > 0.009;
          if (hasDiscrepancy && parsed.data.collectionNote.trim().length < 5) {
            throw Object.assign(
              new Error(`Amount received (${actual.toFixed(2)}) differs from requested (${requested.toFixed(2)}). Enter an explanatory note (min 5 characters) to record this discrepancy for review.`),
              { statusCode: 400 },
            );
          }

          const now = new Date();
          const [saved] = await tx
            .update(cashDepositRequests)
            .set({
              actualAmountReceived: actual.toFixed(2),
              discrepancyFlagged: hasDiscrepancy,
              status: 'CASH_RECEIVED_AWAITING_APPROVAL',
              collectionRef: parsed.data.collectionRef,
              collectionNote: parsed.data.collectionNote,
              confirmedByUserId: actor.userId,
              confirmedByStaffCode: admin.staffCode,
              confirmedByName: actor.fullName,
              confirmedAt: now,
              updatedAt: now,
            })
            .where(eq(cashDepositRequests.id, row.id))
            .returning();

          return saved;
        });

        const settings = await getSettings();
        const [managerIds, headAdminIds] = await Promise.all([
          getRegionalManagerUserIds(updated.regionId),
          getHeadAdminUserIds(),
        ]);
        const discText = updated.discrepancyFlagged
          ? ` (DISCREPANCY: requested ${settings.currencySymbol} ${Number(updated.requestedAmount).toFixed(2)}, received ${settings.currencySymbol} ${actual.toFixed(2)})`
          : '';

        await Promise.all([
          insertNotificationsBatch([updated.userId], {
            title: `Cash received — awaiting approval (${updated.requestRef})`,
            message: `${updated.facilityName} confirmed ${settings.currencySymbol} ${actual.toFixed(2)} physical cash${discText}. Your wallet will be credited once final approval is complete.`,
            linkPath: updated.accountType === 'TRADER' ? '/trader' : '/wallet',
          }),
          insertNotificationsBatch(managerIds, {
            title: `Deposit awaiting final approval (${updated.requestRef})`,
            message: `${actor.fullName} (${admin.staffCode}) confirmed ${settings.currencySymbol} ${actual.toFixed(2)} at ${updated.facilityName}${discText}. Review in Pending Deposit Approvals.`,
            linkPath: '/regional',
          }),
          insertNotificationsBatch(headAdminIds, {
            title: `Deposit awaiting final approval (${updated.requestRef})`,
            message: `${actor.fullName} (${admin.staffCode}) confirmed ${settings.currencySymbol} ${actual.toFixed(2)} at ${updated.facilityName}${discText}.`,
            linkPath: '/admin',
          }),
        ]);

        await logAuditEvent({
          actorUserId: actor.userId,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'CASH_DEPOSIT_CONFIRMED_BY_CENTRE',
          entityType: 'cash_deposit_requests',
          entityId: updated.requestRef,
          facilityCode: updated.facilityCode,
          newValue: {
            requestedAmount: updated.requestedAmount,
            actualAmountReceived: actual.toFixed(2),
            discrepancyFlagged: updated.discrepancyFlagged,
            collectionRef: updated.collectionRef,
          },
          reason: updated.collectionNote || 'Physical cash receipt confirmed by facility administrator',
        });

        const [enriched] = await enrichDepositRequests([updated]);
        res.json({
          request: enriched,
          message: 'Cash receipt recorded. Request moved to CASH RECEIVED – AWAITING FINAL APPROVAL (wallet not yet credited).',
        });
      } catch (err) {
        handleRouteError(res, err, 'Could not confirm physical cash receipt.');
      }
    },
  );

  app.post(
    '/api/ops/cash-deposits/:id/reject',
    requireRoles('DELIVERY_POINT_ADMIN', 'COLLECTION_POINT_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const idParsed = uuidSchema.safeParse(req.params.id);
        if (!idParsed.success) {
          res.status(400).json({ error: 'Invalid deposit request ID.' });
          return;
        }
        const parsed = z.object({ reason: z.string().trim().min(5, 'Enter a reason (at least 5 characters).').max(400) }).safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason required.' });
          return;
        }

        const actor = req.actor!;
        const admin = actor.adminAccount!;
        const expectedType =
          admin.adminRole === 'DELIVERY_POINT_ADMIN' ? 'DELIVERY_POINT' : 'COLLECTION_CENTRE';

        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(cashDepositRequests)
            .where(eq(cashDepositRequests.id, idParsed.data))
            .for('update')
            .limit(1);

          if (!row) throw Object.assign(new Error('Deposit request not found.'), { statusCode: 404 });
          if (row.facilityType !== expectedType || row.facilityId !== admin.assignedFacilityId) {
            throw Object.assign(new Error('You can only reject requests assigned to your own centre.'), { statusCode: 403 });
          }
          if (row.status !== 'PENDING_CASH_COLLECTION') {
            throw Object.assign(new Error(`Cannot reject a request in status ${row.status}.`), { statusCode: 409 });
          }

          const now = new Date();
          const [saved] = await tx
            .update(cashDepositRequests)
            .set({
              status: 'REJECTED',
              rejectionReason: parsed.data.reason,
              decidedByUserId: actor.userId,
              decidedByStaffCode: admin.staffCode,
              decidedByName: actor.fullName,
              decidedByRole: actor.role,
              decidedAt: now,
              updatedAt: now,
            })
            .where(eq(cashDepositRequests.id, row.id))
            .returning();
          return saved;
        });

        const [managerIds, headAdminIds] = await Promise.all([
          getRegionalManagerUserIds(updated.regionId),
          getHeadAdminUserIds(),
        ]);
        await Promise.all([
          insertNotificationsBatch([updated.userId], {
            title: `Deposit request rejected (${updated.requestRef})`,
            message: `${updated.facilityName} rejected your request: ${parsed.data.reason}`,
            linkPath: updated.accountType === 'TRADER' ? '/trader' : '/wallet',
          }),
          insertNotificationsBatch(managerIds, {
            title: `Deposit rejected at centre (${updated.requestRef})`,
            message: `${actor.fullName} rejected ${updated.requestRef} at ${updated.facilityName}: ${parsed.data.reason}`,
            linkPath: '/regional',
          }),
          insertNotificationsBatch(headAdminIds, {
            title: `Deposit rejected at centre (${updated.requestRef})`,
            message: `${actor.fullName} rejected ${updated.requestRef} at ${updated.facilityName}: ${parsed.data.reason}`,
            linkPath: '/admin',
          }),
        ]);

        await logAuditEvent({
          actorUserId: actor.userId,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'CASH_DEPOSIT_REJECTED_BY_CENTRE',
          entityType: 'cash_deposit_requests',
          entityId: updated.requestRef,
          facilityCode: updated.facilityCode,
          reason: parsed.data.reason,
        });

        const [enriched] = await enrichDepositRequests([updated]);
        res.json({ request: enriched });
      } catch (err) {
        handleRouteError(res, err, 'Could not reject deposit request.');
      }
    },
  );

  // ── 4. Regional Manager & Head Admin: Pending Deposit Approvals ─────────────
  app.get('/api/regional/deposits', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const actor = req.actor!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';
      const scopedRegionId = isHead
        ? typeof req.query.regionId === 'string' && uuidSchema.safeParse(req.query.regionId).success
          ? req.query.regionId
          : null
        : actor.adminAccount?.assignedRegionId ?? null;

      if (!isHead && !scopedRegionId) {
        res.status(403).json({ error: 'No region is assigned to your Regional Manager account.' });
        return;
      }

      const statusFilter = typeof req.query.status === 'string' && req.query.status.trim() && req.query.status !== 'ALL'
        ? req.query.status.trim()
        : null;

      const conditions = [];
      if (scopedRegionId) conditions.push(eq(cashDepositRequests.regionId, scopedRegionId));
      if (statusFilter) conditions.push(eq(cashDepositRequests.status, statusFilter));

      const rawRows = await db
        .select()
        .from(cashDepositRequests)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(cashDepositRequests.createdAt))
        .limit(300);

      // Summary across the region (unfiltered by status)
      const allRegionRows = scopedRegionId
        ? await db
            .select({
              status: cashDepositRequests.status,
              requestedAmount: cashDepositRequests.requestedAmount,
              actualAmountReceived: cashDepositRequests.actualAmountReceived,
            })
            .from(cashDepositRequests)
            .where(eq(cashDepositRequests.regionId, scopedRegionId))
        : await db
            .select({
              status: cashDepositRequests.status,
              requestedAmount: cashDepositRequests.requestedAmount,
              actualAmountReceived: cashDepositRequests.actualAmountReceived,
            })
            .from(cashDepositRequests);

      const summary = {
        totalRequests: allRegionRows.length,
        pendingCollection: allRegionRows.filter((r) => r.status === 'PENDING_CASH_COLLECTION').length,
        awaitingApproval: allRegionRows.filter((r) => r.status === 'CASH_RECEIVED_AWAITING_APPROVAL').length,
        approvedCount: allRegionRows.filter((r) => r.status === 'APPROVED').length,
        rejectedCount: allRegionRows.filter((r) => r.status === 'REJECTED').length,
        approvedTotal: allRegionRows
          .filter((r) => r.status === 'APPROVED')
          .reduce((acc, r) => acc + Number(r.actualAmountReceived ?? r.requestedAmount ?? 0), 0)
          .toFixed(2),
      };

      const settings = await getSettings();
      const requests = await enrichDepositRequests(rawRows);
      res.json({ currencySymbol: settings.currencySymbol, summary, requests });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load deposit approval queue.');
    }
  });

  app.post('/api/regional/deposits/:id/approve', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid deposit request ID.' });
        return;
      }
      const actor = req.actor!;
      const admin = actor.adminAccount!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';
      const settings = await getSettings();

      const result = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(cashDepositRequests)
          .where(eq(cashDepositRequests.id, idParsed.data))
          .for('update')
          .limit(1);

        if (!row) throw Object.assign(new Error('Deposit request not found.'), { statusCode: 404 });
        if (!isHead && row.regionId !== admin.assignedRegionId) {
          throw Object.assign(new Error('Regional Managers can only approve deposits in their assigned region.'), { statusCode: 403 });
        }
        if (row.status === 'APPROVED' || row.ledgerEntryId) {
          throw Object.assign(new Error('This deposit has already been approved and credited. Duplicate credits are blocked.'), { statusCode: 409 });
        }
        if (row.status !== 'CASH_RECEIVED_AWAITING_APPROVAL') {
          throw Object.assign(
            new Error('Physical cash receipt must be confirmed by the Delivery Point or Collection Centre Administrator before final approval.'),
            { statusCode: 400 },
          );
        }

        const creditAmount = roundMoney(Number(row.actualAmountReceived ?? 0));
        if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
          throw Object.assign(new Error('Actual cash amount received is missing or invalid.'), { statusCode: 400 });
        }

        const seq = await nextSequence('LEDGER_CASH_DEP');
        const entryRef = `LED-DEP-${new Date().getFullYear()}-${String(seq).padStart(6, '0')}`;
        const category = row.accountType === 'TRADER' ? 'TRADER_WALLET_TOPUP' : 'CUSTOMER_WALLET_TOPUP';

        const [ledger] = await tx
          .insert(ledgerEntries)
          .values({
            entryRef,
            category,
            direction: 'CREDIT',
            amount: creditAmount.toFixed(2),
            currencyCode: settings.currencyCode,
            customerId: row.accountType === 'CUSTOMER' ? row.customerId : null,
            traderId: row.accountType === 'TRADER' ? row.traderId : null,
            description: `Approved physical cash deposit ${row.requestRef} collected at ${row.facilityName} (${row.facilityCode}) · Approved by ${actor.fullName} (${admin.staffCode})`,
          })
          .returning();

        const now = new Date();
        const [saved] = await tx
          .update(cashDepositRequests)
          .set({
            status: 'APPROVED',
            decidedByUserId: actor.userId,
            decidedByStaffCode: admin.staffCode,
            decidedByName: actor.fullName,
            decidedByRole: actor.role,
            decidedAt: now,
            ledgerEntryId: ledger.id,
            walletTransactionRef: entryRef,
            updatedAt: now,
          })
          .where(eq(cashDepositRequests.id, row.id))
          .returning();

        let newBalance = 0;
        if (row.accountType === 'CUSTOMER' && row.customerId) {
          newBalance = await getCustomerWalletBalance(row.customerId, tx);
        } else if (row.accountType === 'TRADER' && row.traderId) {
          newBalance = await getTraderWalletBalance(row.traderId, tx);
        }

        return { saved, entryRef, creditAmount, newBalance };
      });

      const { saved, entryRef, creditAmount, newBalance } = result;
      const [centreAdminIds, managerIds, headAdminIds] = await Promise.all([
        getFacilityAdminUserIds(saved.facilityType as 'DELIVERY_POINT' | 'COLLECTION_CENTRE', saved.facilityId),
        getRegionalManagerUserIds(saved.regionId),
        getHeadAdminUserIds(),
      ]);

      await Promise.all([
        insertNotificationsBatch([saved.userId], {
          title: `Deposit approved — wallet credited (${saved.requestRef})`,
          message: `${settings.currencySymbol} ${creditAmount.toFixed(2)} has been credited to your wallet (Ref: ${entryRef}). New balance: ${settings.currencySymbol} ${newBalance.toFixed(2)}.`,
          linkPath: saved.accountType === 'TRADER' ? '/trader' : '/wallet',
        }),
        insertNotificationsBatch(centreAdminIds, {
          title: `Deposit approved (${saved.requestRef})`,
          message: `${actor.fullName} approved ${settings.currencySymbol} ${creditAmount.toFixed(2)} for ${saved.requestRef} collected at your centre.`,
          linkPath: '/ops',
        }),
        insertNotificationsBatch(managerIds, {
          title: `Deposit approved (${saved.requestRef})`,
          message: `${actor.fullName} (${admin.staffCode}) approved ${settings.currencySymbol} ${creditAmount.toFixed(2)} · Wallet Ref ${entryRef}.`,
          linkPath: '/regional',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `Deposit approved (${saved.requestRef})`,
          message: `${actor.fullName} (${admin.staffCode}) approved ${settings.currencySymbol} ${creditAmount.toFixed(2)} · Wallet Ref ${entryRef}.`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CASH_DEPOSIT_APPROVED_WALLET_CREDITED',
        entityType: 'cash_deposit_requests',
        entityId: saved.requestRef,
        facilityCode: saved.facilityCode,
        newValue: {
          accountType: saved.accountType,
          creditedAmount: creditAmount.toFixed(2),
          walletTransactionRef: entryRef,
          newBalance: newBalance.toFixed(2),
          confirmedByStaffCode: saved.confirmedByStaffCode,
        },
      });

      const [enriched] = await enrichDepositRequests([saved]);
      res.json({ request: enriched, walletTransactionRef: entryRef, newBalance: newBalance.toFixed(2) });
    } catch (err) {
      handleRouteError(res, err, 'Could not approve cash deposit.');
    }
  });

  app.post('/api/regional/deposits/:id/reject', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid deposit request ID.' });
        return;
      }
      const parsed = z.object({ reason: z.string().trim().min(5, 'Provide a clear rejection reason (min 5 characters).').max(400) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason required.' });
        return;
      }

      const actor = req.actor!;
      const admin = actor.adminAccount!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(cashDepositRequests)
          .where(eq(cashDepositRequests.id, idParsed.data))
          .for('update')
          .limit(1);

        if (!row) throw Object.assign(new Error('Deposit request not found.'), { statusCode: 404 });
        if (!isHead && row.regionId !== admin.assignedRegionId) {
          throw Object.assign(new Error('Regional Managers can only reject deposits in their assigned region.'), { statusCode: 403 });
        }
        if (row.status === 'APPROVED') {
          throw Object.assign(new Error('Approved deposits cannot be rejected because the wallet has already been credited.'), { statusCode: 409 });
        }
        if (row.status === 'REJECTED' || row.status === 'CANCELLED') {
          throw Object.assign(new Error(`Deposit is already ${row.status}.`), { statusCode: 409 });
        }

        const wasPhysicallyCollected = row.status === 'CASH_RECEIVED_AWAITING_APPROVAL';
        const now = new Date();
        const [saved] = await tx
          .update(cashDepositRequests)
          .set({
            status: 'REJECTED',
            rejectionReason: parsed.data.reason,
            refundReconciliationStatus: wasPhysicallyCollected ? 'PENDING_RETURN' : 'NONE',
            decidedByUserId: actor.userId,
            decidedByStaffCode: admin.staffCode,
            decidedByName: actor.fullName,
            decidedByRole: actor.role,
            decidedAt: now,
            updatedAt: now,
          })
          .where(eq(cashDepositRequests.id, row.id))
          .returning();
        return saved;
      });

      const [centreAdminIds, managerIds, headAdminIds] = await Promise.all([
        getFacilityAdminUserIds(updated.facilityType as 'DELIVERY_POINT' | 'COLLECTION_CENTRE', updated.facilityId),
        getRegionalManagerUserIds(updated.regionId),
        getHeadAdminUserIds(),
      ]);

      const refundNote =
        updated.refundReconciliationStatus === 'PENDING_RETURN'
          ? ' Physical cash return reconciliation is required and tracked separately.'
          : '';

      await Promise.all([
        insertNotificationsBatch([updated.userId], {
          title: `Deposit request rejected (${updated.requestRef})`,
          message: `Reason: ${parsed.data.reason}.${refundNote} Your wallet was not credited.`,
          linkPath: updated.accountType === 'TRADER' ? '/trader' : '/wallet',
        }),
        insertNotificationsBatch(centreAdminIds, {
          title: `Deposit rejected (${updated.requestRef})`,
          message: `${actor.fullName} rejected ${updated.requestRef}: ${parsed.data.reason}.${refundNote}`,
          linkPath: '/ops',
        }),
        insertNotificationsBatch(managerIds, {
          title: `Deposit rejected (${updated.requestRef})`,
          message: `${actor.fullName} rejected ${updated.requestRef}: ${parsed.data.reason}.${refundNote}`,
          linkPath: '/regional',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `Deposit rejected (${updated.requestRef})`,
          message: `${actor.fullName} rejected ${updated.requestRef}: ${parsed.data.reason}.${refundNote}`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CASH_DEPOSIT_REJECTED_FINAL',
        entityType: 'cash_deposit_requests',
        entityId: updated.requestRef,
        facilityCode: updated.facilityCode,
        reason: parsed.data.reason,
        newValue: { refundReconciliationStatus: updated.refundReconciliationStatus },
      });

      const [enriched] = await enrichDepositRequests([updated]);
      res.json({ request: enriched });
    } catch (err) {
      handleRouteError(res, err, 'Could not reject deposit request.');
    }
  });

  app.post('/api/regional/deposits/:id/mark-refunded', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid deposit request ID.' });
        return;
      }
      const parsed = z.object({ note: z.string().trim().min(5, 'Add a cash return receipt or note.').max(300) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Return documentation note required.' });
        return;
      }
      const actor = req.actor!;
      const admin = actor.adminAccount!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(cashDepositRequests)
          .where(eq(cashDepositRequests.id, idParsed.data))
          .for('update')
          .limit(1);

        if (!row) throw Object.assign(new Error('Deposit request not found.'), { statusCode: 404 });
        if (!isHead && row.regionId !== admin.assignedRegionId) {
          throw Object.assign(new Error('Out of your assigned region.'), { statusCode: 403 });
        }
        if (row.refundReconciliationStatus !== 'PENDING_RETURN') {
          throw Object.assign(new Error('This request is not awaiting cash return reconciliation.'), { statusCode: 409 });
        }

        const [saved] = await tx
          .update(cashDepositRequests)
          .set({
            refundReconciliationStatus: 'RETURNED',
            refundReconciledAt: new Date(),
            refundReconciledNote: parsed.data.note,
            updatedAt: new Date(),
          })
          .where(eq(cashDepositRequests.id, row.id))
          .returning();
        return saved;
      });

      const [centreAdminIds, headAdminIds] = await Promise.all([
        getFacilityAdminUserIds(updated.facilityType as 'DELIVERY_POINT' | 'COLLECTION_CENTRE', updated.facilityId),
        getHeadAdminUserIds(),
      ]);

      await Promise.all([
        insertNotificationsBatch([updated.userId], {
          title: `Cash return reconciled (${updated.requestRef})`,
          message: `The physical cash for rejected deposit ${updated.requestRef} has been marked as returned (${parsed.data.note}).`,
          linkPath: updated.accountType === 'TRADER' ? '/trader' : '/wallet',
        }),
        insertNotificationsBatch(centreAdminIds, {
          title: `Cash return reconciled (${updated.requestRef})`,
          message: `${actor.fullName} reconciled cash return for ${updated.requestRef}: ${parsed.data.note}`,
          linkPath: '/ops',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `Cash return reconciled (${updated.requestRef})`,
          message: `${actor.fullName} reconciled cash return for ${updated.requestRef}: ${parsed.data.note}`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CASH_DEPOSIT_REFUND_RECONCILED',
        entityType: 'cash_deposit_requests',
        entityId: updated.requestRef,
        facilityCode: updated.facilityCode,
        reason: parsed.data.note,
      });

      const [enriched] = await enrichDepositRequests([updated]);
      res.json({ request: enriched });
    } catch (err) {
      handleRouteError(res, err, 'Could not mark physical cash return.');
    }
  });

  // ── 5. Regional Manager Dashboard Overview, Centres & Issue Reporting ──────
  app.get('/api/regional/overview', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const actor = req.actor!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';
      const regionId = isHead
        ? typeof req.query.regionId === 'string' && uuidSchema.safeParse(req.query.regionId).success
          ? req.query.regionId
          : null
        : actor.adminAccount?.assignedRegionId ?? null;

      if (!isHead && !regionId) {
        res.status(403).json({ error: 'No region assigned to your account.' });
        return;
      }

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const [regionRow, custRows, tradRows, dpRows, ccRows, depRows, issueRows, settings] = await Promise.all([
        regionId ? db.select().from(regions).where(eq(regions.id, regionId)).limit(1) : Promise.resolve([]),
        db
          .select({
            id: customerProfiles.id,
            regionId: customerProfiles.regionId,
            createdAt: customerProfiles.createdAt,
            referredByManagerId: customerProfiles.referredByManagerId,
          })
          .from(customerProfiles)
          .where(regionId ? eq(customerProfiles.regionId, regionId) : undefined),
        db
          .select({
            id: traderProfiles.id,
            regionId: traderProfiles.regionId,
            verificationStatus: traderProfiles.verificationStatus,
            createdAt: traderProfiles.createdAt,
            referredByManagerId: traderProfiles.referredByManagerId,
          })
          .from(traderProfiles)
          .where(regionId ? eq(traderProfiles.regionId, regionId) : undefined),
        db.select().from(deliveryPoints).where(regionId ? eq(deliveryPoints.regionId, regionId) : undefined),
        db.select().from(collectionCentres).where(regionId ? eq(collectionCentres.regionId, regionId) : undefined),
        db
          .select({
            id: cashDepositRequests.id,
            status: cashDepositRequests.status,
            requestedAmount: cashDepositRequests.requestedAmount,
            actualAmountReceived: cashDepositRequests.actualAmountReceived,
            createdAt: cashDepositRequests.createdAt,
          })
          .from(cashDepositRequests)
          .where(regionId ? eq(cashDepositRequests.regionId, regionId) : undefined),
        db
          .select({ id: regionalIssueReports.id, status: regionalIssueReports.status })
          .from(regionalIssueReports)
          .where(regionId ? eq(regionalIssueReports.regionId, regionId) : undefined),
        getSettings(),
      ]);

      const managerId = actor.adminAccount?.id;
      const attributedCustomers = isHead
        ? custRows.filter((c) => Boolean(c.referredByManagerId)).length
        : custRows.filter((c) => c.referredByManagerId === managerId).length;
      const attributedTraders = isHead
        ? tradRows.filter((t) => Boolean(t.referredByManagerId)).length
        : tradRows.filter((t) => t.referredByManagerId === managerId).length;

      res.json({
        currencySymbol: settings.currencySymbol,
        region: regionRow[0] ?? null,
        manager: {
          staffCode: actor.adminAccount?.staffCode ?? '',
          referralCode: actor.adminAccount?.referralCode ?? null,
        },
        kpis: {
          totalCustomers: custRows.length,
          newCustomers30d: custRows.filter((c) => new Date(c.createdAt) >= thirtyDaysAgo).length,
          totalTraders: tradRows.length,
          approvedTraders: tradRows.filter((t) => t.verificationStatus === 'APPROVED').length,
          newTraders30d: tradRows.filter((t) => new Date(t.createdAt) >= thirtyDaysAgo).length,
          activeDeliveryPoints: dpRows.filter((d) => d.active).length,
          totalDeliveryPoints: dpRows.length,
          activeCollectionCentres: ccRows.filter((c) => c.active).length,
          totalCollectionCentres: ccRows.length,
          totalDepositRequests: depRows.length,
          pendingCashCollection: depRows.filter((d) => d.status === 'PENDING_CASH_COLLECTION').length,
          awaitingFinalApproval: depRows.filter((d) => d.status === 'CASH_RECEIVED_AWAITING_APPROVAL').length,
          approvedDepositsCount: depRows.filter((d) => d.status === 'APPROVED').length,
          approvedDepositsTotal: depRows
            .filter((d) => d.status === 'APPROVED')
            .reduce((acc, d) => acc + Number(d.actualAmountReceived ?? d.requestedAmount ?? 0), 0)
            .toFixed(2),
          rejectedDepositsCount: depRows.filter((d) => d.status === 'REJECTED').length,
          attributedCustomers,
          attributedTraders,
          openIssues: issueRows.filter((i) => i.status !== 'RESOLVED').length,
        },
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load regional overview.');
    }
  });

  app.get('/api/regional/centres', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const actor = req.actor!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';
      const regionId = isHead
        ? typeof req.query.regionId === 'string' && uuidSchema.safeParse(req.query.regionId).success
          ? req.query.regionId
          : null
        : actor.adminAccount?.assignedRegionId ?? null;

      if (!isHead && !regionId) {
        res.status(403).json({ error: 'No region assigned to your account.' });
        return;
      }

      const [dps, ccs, admins, depCounts] = await Promise.all([
        db.select().from(deliveryPoints).where(regionId ? eq(deliveryPoints.regionId, regionId) : undefined).orderBy(asc(deliveryPoints.name)),
        db.select().from(collectionCentres).where(regionId ? eq(collectionCentres.regionId, regionId) : undefined).orderBy(asc(collectionCentres.name)),
        db
          .select({
            id: adminAccounts.id,
            staffCode: adminAccounts.staffCode,
            adminRole: adminAccounts.adminRole,
            assignedFacilityType: adminAccounts.assignedFacilityType,
            assignedFacilityId: adminAccounts.assignedFacilityId,
            active: adminAccounts.active,
            fullName: users.fullName,
            email: users.email,
            phone: users.phone,
          })
          .from(adminAccounts)
          .innerJoin(users, eq(adminAccounts.userId, users.id))
          .where(or(eq(adminAccounts.adminRole, 'DELIVERY_POINT_ADMIN'), eq(adminAccounts.adminRole, 'COLLECTION_POINT_ADMIN'))),
        db
          .select({
            facilityId: cashDepositRequests.facilityId,
            facilityType: cashDepositRequests.facilityType,
            status: cashDepositRequests.status,
            actualAmountReceived: cashDepositRequests.actualAmountReceived,
          })
          .from(cashDepositRequests)
          .where(regionId ? eq(cashDepositRequests.regionId, regionId) : undefined),
      ]);

      const statsFor = (type: 'DELIVERY_POINT' | 'COLLECTION_CENTRE', id: string) => {
        const list = depCounts.filter((d) => d.facilityType === type && d.facilityId === id);
        return {
          totalRequests: list.length,
          pendingCollection: list.filter((d) => d.status === 'PENDING_CASH_COLLECTION').length,
          confirmedAwaiting: list.filter((d) => d.status === 'CASH_RECEIVED_AWAITING_APPROVAL').length,
          approvedTotal: list
            .filter((d) => d.status === 'APPROVED')
            .reduce((acc, d) => acc + Number(d.actualAmountReceived ?? 0), 0)
            .toFixed(2),
        };
      };

      res.json({
        deliveryPoints: dps.map((d) => ({
          ...d,
          kind: 'DELIVERY_POINT' as const,
          code: d.deliveryCode,
          admins: admins.filter((a) => a.assignedFacilityType === 'DELIVERY_POINT' && a.assignedFacilityId === d.id),
          depositStats: statsFor('DELIVERY_POINT', d.id),
        })),
        collectionCentres: ccs.map((c) => ({
          ...c,
          kind: 'COLLECTION_CENTRE' as const,
          code: c.collectionCode,
          admins: admins.filter((a) => a.assignedFacilityType === 'COLLECTION_CENTRE' && a.assignedFacilityId === c.id),
          depositStats: statsFor('COLLECTION_CENTRE', c.id),
        })),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load regional centres.');
    }
  });

  app.get('/api/regional/issues', requireRoles('MAIN_HEAD_ADMIN', 'REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const actor = req.actor!;
      const isHead = actor.role === 'MAIN_HEAD_ADMIN';
      const regionId = isHead ? null : actor.adminAccount?.assignedRegionId ?? null;
      if (!isHead && !regionId) {
        res.status(403).json({ error: 'No region assigned.' });
        return;
      }
      const rows = await db
        .select()
        .from(regionalIssueReports)
        .where(regionId ? eq(regionalIssueReports.regionId, regionId) : undefined)
        .orderBy(desc(regionalIssueReports.createdAt))
        .limit(150);

      const allRegions = await db.select({ id: regions.id, name: regions.name }).from(regions);
      const rMap = new Map(allRegions.map((r) => [r.id, r.name]));
      res.json({
        issues: rows.map((i) => ({ ...i, regionName: rMap.get(i.regionId) ?? '' })),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load issue reports.');
    }
  });

  app.post('/api/regional/issues', requireRoles('REGIONAL_MANAGER'), async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        facilityType: z.enum(['DELIVERY_POINT', 'COLLECTION_CENTRE', 'REGION']).default('REGION'),
        facilityId: z.string().uuid().optional().nullable(),
        facilityName: z.string().trim().max(140).optional().default(''),
        title: z.string().trim().min(4, 'Enter a short title for this issue.').max(140),
        description: z.string().trim().min(10, 'Describe the operational problem clearly.').max(1000),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check issue report inputs.' });
        return;
      }
      const actor = req.actor!;
      const admin = actor.adminAccount!;
      if (!admin.assignedRegionId) {
        res.status(403).json({ error: 'No region assigned to your account.' });
        return;
      }

      let verifiedFacilityId: string | null = null;
      let verifiedFacilityName = '';
      if (parsed.data.facilityType === 'DELIVERY_POINT' && parsed.data.facilityId) {
        const [dp] = await db
          .select({ id: deliveryPoints.id, name: deliveryPoints.name, regionId: deliveryPoints.regionId })
          .from(deliveryPoints)
          .where(eq(deliveryPoints.id, parsed.data.facilityId))
          .limit(1);
        if (!dp || dp.regionId !== admin.assignedRegionId) {
          res.status(403).json({ error: 'You can only report issues for Delivery Points in your assigned region.' });
          return;
        }
        verifiedFacilityId = dp.id;
        verifiedFacilityName = dp.name;
      } else if (parsed.data.facilityType === 'COLLECTION_CENTRE' && parsed.data.facilityId) {
        const [cc] = await db
          .select({ id: collectionCentres.id, name: collectionCentres.name, regionId: collectionCentres.regionId })
          .from(collectionCentres)
          .where(eq(collectionCentres.id, parsed.data.facilityId))
          .limit(1);
        if (!cc || cc.regionId !== admin.assignedRegionId) {
          res.status(403).json({ error: 'You can only report issues for Collection Centres in your assigned region.' });
          return;
        }
        verifiedFacilityId = cc.id;
        verifiedFacilityName = cc.name;
      }

      const reportRef = await generateRef('ISS');
      const [created] = await db
        .insert(regionalIssueReports)
        .values({
          reportRef,
          regionId: admin.assignedRegionId,
          reportedByUserId: actor.userId,
          reportedByStaffCode: admin.staffCode,
          facilityType: parsed.data.facilityType,
          facilityId: verifiedFacilityId,
          facilityName: verifiedFacilityName,
          title: parsed.data.title,
          description: parsed.data.description,
          priority: parsed.data.priority,
        })
        .returning();

      const headAdminIds = await getHeadAdminUserIds();
      await insertNotificationsBatch(headAdminIds, {
        title: `Regional issue reported (${reportRef})`,
        message: `${actor.fullName} (${admin.staffCode}) reported [${parsed.data.priority}]: ${parsed.data.title}`,
        linkPath: '/admin',
      });

      await logAuditEvent({
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: 'REGIONAL_MANAGER',
        action: 'REGIONAL_ISSUE_REPORTED',
        entityType: 'regional_issue_reports',
        entityId: reportRef,
        newValue: { priority: parsed.data.priority, facilityType: parsed.data.facilityType, title: parsed.data.title },
      });

      res.status(201).json({ issue: created });
    } catch (err) {
      handleRouteError(res, err, 'Could not submit issue report.');
    }
  });

  // ── 6. Head Admin Regional Management (All 16 Regions, Managers, Reassignment) ──
  app.get('/api/admin/regional/overview', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
    try {
      const [allRegions, managerRows, dpRows, ccRows, custRows, tradRows, depRows, issueRows, settings] = await Promise.all([
        db.select().from(regions).orderBy(asc(regions.name)),
        db
          .select({
            id: adminAccounts.id,
            userId: adminAccounts.userId,
            staffCode: adminAccounts.staffCode,
            assignedRegionId: adminAccounts.assignedRegionId,
            referralCode: adminAccounts.referralCode,
            notes: adminAccounts.notes,
            active: adminAccounts.active,
            lastLoginAt: adminAccounts.lastLoginAt,
            createdAt: adminAccounts.createdAt,
            fullName: users.fullName,
            email: users.email,
            phone: users.phone,
            userStatus: users.status,
          })
          .from(adminAccounts)
          .innerJoin(users, eq(adminAccounts.userId, users.id))
          .where(eq(adminAccounts.adminRole, 'REGIONAL_MANAGER'))
          .orderBy(desc(adminAccounts.createdAt)),
        db.select().from(deliveryPoints).orderBy(asc(deliveryPoints.name)),
        db.select().from(collectionCentres).orderBy(asc(collectionCentres.name)),
        db.select({ regionId: customerProfiles.regionId, referredByManagerId: customerProfiles.referredByManagerId }).from(customerProfiles),
        db.select({ regionId: traderProfiles.regionId, referredByManagerId: traderProfiles.referredByManagerId }).from(traderProfiles),
        db
          .select({
            regionId: cashDepositRequests.regionId,
            status: cashDepositRequests.status,
            actualAmountReceived: cashDepositRequests.actualAmountReceived,
          })
          .from(cashDepositRequests),
        db.select().from(regionalIssueReports).orderBy(desc(regionalIssueReports.createdAt)).limit(100),
        getSettings(),
      ]);

      const regionSummaries = allRegions.map((reg) => {
        const regManagers = managerRows.filter((m) => m.assignedRegionId === reg.id);
        const regDps = dpRows.filter((d) => d.regionId === reg.id);
        const regCcs = ccRows.filter((c) => c.regionId === reg.id);
        const regDeps = depRows.filter((d) => d.regionId === reg.id);
        const regIssues = issueRows.filter((i) => i.regionId === reg.id && i.status !== 'RESOLVED');
        return {
          ...reg,
          managers: regManagers.map((m) => ({ staffCode: m.staffCode, fullName: m.fullName, active: m.active })),
          deliveryPointsCount: regDps.length,
          activeDeliveryPointsCount: regDps.filter((d) => d.active).length,
          collectionCentresCount: regCcs.length,
          activeCollectionCentresCount: regCcs.filter((c) => c.active).length,
          customersCount: custRows.filter((c) => c.regionId === reg.id).length,
          tradersCount: tradRows.filter((t) => t.regionId === reg.id).length,
          pendingCollection: regDeps.filter((d) => d.status === 'PENDING_CASH_COLLECTION').length,
          awaitingApproval: regDeps.filter((d) => d.status === 'CASH_RECEIVED_AWAITING_APPROVAL').length,
          approvedTotal: regDeps
            .filter((d) => d.status === 'APPROVED')
            .reduce((acc, d) => acc + Number(d.actualAmountReceived ?? 0), 0)
            .toFixed(2),
          openIssuesCount: regIssues.length,
        };
      });

      const rMap = new Map(allRegions.map((r) => [r.id, r.name]));
      res.json({
        currencySymbol: settings.currencySymbol,
        regions: regionSummaries,
        managers: managerRows.map((m) => ({
          ...m,
          regionName: m.assignedRegionId ? rMap.get(m.assignedRegionId) ?? '' : '',
          attributedCustomers: custRows.filter((c) => c.referredByManagerId === m.id).length,
          attributedTraders: tradRows.filter((t) => t.referredByManagerId === m.id).length,
        })),
        deliveryPoints: dpRows.map((d) => ({ ...d, regionName: rMap.get(d.regionId) ?? '' })),
        collectionCentres: ccRows.map((c) => ({ ...c, regionName: rMap.get(c.regionId) ?? '' })),
        issues: issueRows.map((i) => ({ ...i, regionName: rMap.get(i.regionId) ?? '' })),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load national regional overview.');
    }
  });

  app.post('/api/admin/regional/managers', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        fullName: z.string().trim().min(2, 'Enter manager full name.').max(120),
        phone: z.string().trim().min(7, 'Enter a valid phone number.').max(25),
        email: z.string().trim().email('Enter a valid email address.'),
        assignedRegionId: z.string().uuid('Select one of Ghana’s 16 regions.'),
        password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
        staffCode: z.string().trim().max(32).optional(),
        notes: z.string().trim().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check manager details.' });
        return;
      }

      const [regionRow] = await db.select().from(regions).where(eq(regions.id, parsed.data.assignedRegionId)).limit(1);
      if (!regionRow) {
        res.status(400).json({ error: 'Selected region was not found.' });
        return;
      }

      const emailLower = parsed.data.email.toLowerCase();
      const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, emailLower)).limit(1);
      if (existingUser) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const seq = await nextSequence(`RM_${regionRow.code}`);
      const staffCode = parsed.data.staffCode?.trim().toUpperCase() || `RM-${regionRow.code}-${String(seq).padStart(3, '0')}`;
      const referralCode = `DWM-${regionRow.code}-${String(seq).padStart(3, '0')}`;

      const [dupCode] = await db.select({ id: adminAccounts.id }).from(adminAccounts).where(eq(adminAccounts.staffCode, staffCode)).limit(1);
      if (dupCode) {
        res.status(409).json({ error: `Manager ID ${staffCode} is already in use.` });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const created = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            email: emailLower,
            phone: parsed.data.phone,
            whatsappNumber: parsed.data.phone,
            fullName: parsed.data.fullName,
            role: 'REGIONAL_MANAGER',
            status: 'ACTIVE',
            passwordHash,
          })
          .returning();

        const [adm] = await tx
          .insert(adminAccounts)
          .values({
            userId: u.id,
            staffCode,
            adminRole: 'REGIONAL_MANAGER',
            assignedRegionId: regionRow.id,
            referralCode,
            notes: parsed.data.notes,
            active: true,
          })
          .returning();

        return { user: u, admin: adm };
      });

      const headAdminIds = await getHeadAdminUserIds();
      await Promise.all([
        insertNotificationsBatch([created.user.id], {
          title: `Welcome, Regional Manager (${regionRow.name})`,
          message: `Your account (${staffCode}) is active for ${regionRow.name}. Sign in at /ops/login using your Manager ID or email.`,
          linkPath: '/regional',
        }),
        insertNotificationsBatch(headAdminIds, {
          title: `Regional Manager created (${staffCode})`,
          message: `${parsed.data.fullName} assigned to ${regionRow.name} with referral code ${referralCode}.`,
          linkPath: '/admin',
        }),
      ]);

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'MAIN_HEAD_ADMIN',
        action: 'REGIONAL_MANAGER_CREATED',
        entityType: 'admin_accounts',
        entityId: staffCode,
        newValue: { fullName: parsed.data.fullName, email: emailLower, region: regionRow.name, referralCode },
      });

      res.status(201).json({
        manager: {
          id: created.admin.id,
          userId: created.user.id,
          staffCode,
          referralCode,
          fullName: created.user.fullName,
          email: created.user.email,
          phone: created.user.phone,
          assignedRegionId: regionRow.id,
          regionName: regionRow.name,
          active: true,
        },
      });
    } catch (err) {
      handleRouteError(res, err, 'Could not create Regional Manager account.');
    }
  });

  app.patch('/api/admin/regional/managers/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid manager ID.' });
        return;
      }
      const schema = z.object({
        fullName: z.string().trim().min(2).max(120).optional(),
        phone: z.string().trim().min(7).max(25).optional(),
        assignedRegionId: z.string().uuid().optional(),
        active: z.boolean().optional(),
        userStatus: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
        notes: z.string().trim().max(300).optional(),
        newPassword: z.string().min(8).max(128).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update fields.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(adminAccounts)
        .where(and(eq(adminAccounts.id, idParsed.data), eq(adminAccounts.adminRole, 'REGIONAL_MANAGER')))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Regional Manager not found.' });
        return;
      }

      let newRegionName: string | null = null;
      if (parsed.data.assignedRegionId) {
        const [reg] = await db.select({ id: regions.id, name: regions.name }).from(regions).where(eq(regions.id, parsed.data.assignedRegionId)).limit(1);
        if (!reg) {
          res.status(400).json({ error: 'Selected region does not exist.' });
          return;
        }
        newRegionName = reg.name;
      }

      const effectiveActive =
        parsed.data.active !== undefined
          ? parsed.data.active
          : parsed.data.userStatus === 'SUSPENDED'
            ? false
            : parsed.data.userStatus === 'ACTIVE'
              ? true
              : undefined;
      const effectiveUserStatus =
        effectiveActive === false
          ? 'SUSPENDED'
          : effectiveActive === true
            ? 'ACTIVE'
            : parsed.data.userStatus;

      await db.transaction(async (tx) => {
        if (parsed.data.fullName || parsed.data.phone || effectiveUserStatus || parsed.data.newPassword) {
          const userPatch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
          if (parsed.data.fullName) userPatch.fullName = parsed.data.fullName;
          if (parsed.data.phone) {
            userPatch.phone = parsed.data.phone;
            userPatch.whatsappNumber = parsed.data.phone;
          }
          if (effectiveUserStatus) userPatch.status = effectiveUserStatus;
          if (parsed.data.newPassword) userPatch.passwordHash = await hashPassword(parsed.data.newPassword);
          await tx.update(users).set(userPatch).where(eq(users.id, existing.userId));
        }

        const adminPatch: Partial<typeof adminAccounts.$inferInsert> = {};
        if (parsed.data.assignedRegionId) adminPatch.assignedRegionId = parsed.data.assignedRegionId;
        if (effectiveActive !== undefined) adminPatch.active = effectiveActive;
        if (parsed.data.notes !== undefined) adminPatch.notes = parsed.data.notes;
        if (Object.keys(adminPatch).length > 0) {
          await tx.update(adminAccounts).set(adminPatch).where(eq(adminAccounts.id, existing.id));
        }
      });

      const statusChanged = effectiveActive !== undefined && effectiveActive !== existing.active;
      const regionChanged = Boolean(parsed.data.assignedRegionId && parsed.data.assignedRegionId !== existing.assignedRegionId);
      if (statusChanged || regionChanged || parsed.data.newPassword) {
        const changes: string[] = [];
        if (statusChanged) changes.push(effectiveActive ? 'account reactivated' : 'account suspended');
        if (regionChanged && newRegionName) changes.push(`reassigned to ${newRegionName}`);
        if (parsed.data.newPassword) changes.push('password reset');
        await insertNotificationsBatch([existing.userId], {
          title: `Account updated (${existing.staffCode})`,
          message: `Head Admin updated your Regional Manager account: ${changes.join(', ')}.`,
          linkPath: '/regional',
        });
      }

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'MAIN_HEAD_ADMIN',
        action: 'REGIONAL_MANAGER_UPDATED',
        entityType: 'admin_accounts',
        entityId: existing.staffCode,
        newValue: {
          assignedRegionId: parsed.data.assignedRegionId,
          active: effectiveActive,
          userStatus: effectiveUserStatus,
          passwordReset: Boolean(parsed.data.newPassword),
        },
      });

      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err, 'Could not update Regional Manager account.');
    }
  });

  app.patch('/api/admin/regional/facilities/:kind/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
    try {
      const kind = req.params.kind;
      if (kind !== 'DELIVERY_POINT' && kind !== 'COLLECTION_CENTRE') {
        res.status(400).json({ error: 'Invalid facility type.' });
        return;
      }
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid facility ID.' });
        return;
      }
      const schema = z.object({
        regionId: z.string().uuid().optional(),
        cashCollectionEnabled: z.boolean().optional(),
        establishmentStatus: z.enum(['PLANNING', 'ESTABLISHING', 'OPERATIONAL', 'PAUSED']).optional(),
        contactPhone: z.string().trim().max(30).optional(),
        active: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid facility update.' });
        return;
      }

      let targetRegionName: string | null = null;
      if (parsed.data.regionId) {
        const [reg] = await db.select({ id: regions.id, name: regions.name }).from(regions).where(eq(regions.id, parsed.data.regionId)).limit(1);
        if (!reg) {
          res.status(400).json({ error: 'Selected region does not exist.' });
          return;
        }
        targetRegionName = reg.name;
      }

      let previousRegionId: string | null = null;
      let facilityName = '';
      let facilityCode = '';

      if (kind === 'DELIVERY_POINT') {
        const [before] = await db.select().from(deliveryPoints).where(eq(deliveryPoints.id, idParsed.data)).limit(1);
        if (!before) {
          res.status(404).json({ error: 'Delivery Point not found.' });
          return;
        }
        previousRegionId = before.regionId;
        facilityName = before.name;
        facilityCode = before.deliveryCode;

        const patch: Partial<typeof deliveryPoints.$inferInsert> = { updatedAt: new Date() };
        if (parsed.data.regionId) patch.regionId = parsed.data.regionId;
        if (parsed.data.cashCollectionEnabled !== undefined) patch.cashCollectionEnabled = parsed.data.cashCollectionEnabled;
        if (parsed.data.establishmentStatus) patch.establishmentStatus = parsed.data.establishmentStatus;
        if (parsed.data.contactPhone !== undefined) patch.contactPhone = parsed.data.contactPhone;
        if (parsed.data.active !== undefined) patch.active = parsed.data.active;
        await db.update(deliveryPoints).set(patch).where(eq(deliveryPoints.id, idParsed.data));
      } else {
        const [before] = await db.select().from(collectionCentres).where(eq(collectionCentres.id, idParsed.data)).limit(1);
        if (!before) {
          res.status(404).json({ error: 'Collection Centre not found.' });
          return;
        }
        previousRegionId = before.regionId;
        facilityName = before.name;
        facilityCode = before.collectionCode;

        const patch: Partial<typeof collectionCentres.$inferInsert> = { updatedAt: new Date() };
        if (parsed.data.regionId) patch.regionId = parsed.data.regionId;
        if (parsed.data.cashCollectionEnabled !== undefined) patch.cashCollectionEnabled = parsed.data.cashCollectionEnabled;
        if (parsed.data.establishmentStatus) patch.establishmentStatus = parsed.data.establishmentStatus;
        if (parsed.data.contactPhone !== undefined) patch.contactPhone = parsed.data.contactPhone;
        if (parsed.data.active !== undefined) patch.active = parsed.data.active;
        await db.update(collectionCentres).set(patch).where(eq(collectionCentres.id, idParsed.data));
      }

      if (parsed.data.regionId && previousRegionId && parsed.data.regionId !== previousRegionId) {
        const [newManagerIds, oldManagerIds, centreAdminIds] = await Promise.all([
          getRegionalManagerUserIds(parsed.data.regionId),
          getRegionalManagerUserIds(previousRegionId),
          getFacilityAdminUserIds(kind, idParsed.data),
        ]);
        const kindLabel = kind === 'DELIVERY_POINT' ? 'Delivery Point' : 'Collection Centre';
        await Promise.all([
          insertNotificationsBatch(newManagerIds, {
            title: `${kindLabel} assigned to your region (${facilityCode})`,
            message: `${facilityName} (${facilityCode}) has been reassigned to ${targetRegionName || 'your region'}.`,
            linkPath: '/regional',
          }),
          insertNotificationsBatch(oldManagerIds, {
            title: `${kindLabel} reassigned (${facilityCode})`,
            message: `${facilityName} (${facilityCode}) was moved to ${targetRegionName || 'another region'}.`,
            linkPath: '/regional',
          }),
          insertNotificationsBatch(centreAdminIds, {
            title: `Centre region updated (${facilityCode})`,
            message: `${facilityName} is now assigned to ${targetRegionName || 'a new region'}.`,
            linkPath: '/ops',
          }),
        ]);
      }

      invalidateLocationsCache();
      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: 'MAIN_HEAD_ADMIN',
        action: 'FACILITY_REGIONAL_SETTINGS_UPDATED',
        entityType: kind === 'DELIVERY_POINT' ? 'delivery_points' : 'collection_centres',
        entityId: idParsed.data,
        facilityCode,
        newValue: parsed.data as Record<string, unknown>,
      });

      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err, 'Could not update facility settings.');
    }
  });

  app.patch('/api/admin/regional/issues/:id', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid issue ID.' });
        return;
      }
      const schema = z.object({
        status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED']),
        resolutionNotes: z.string().trim().max(500).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid issue update.' });
        return;
      }

      const [updated] = await db
        .update(regionalIssueReports)
        .set({
          status: parsed.data.status,
          resolutionNotes: parsed.data.resolutionNotes,
          ...(parsed.data.status === 'RESOLVED' ? { resolvedByUserId: req.actor!.userId, resolvedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(regionalIssueReports.id, idParsed.data))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Issue report not found.' });
        return;
      }

      await insertNotificationsBatch([updated.reportedByUserId], {
        title: `Issue ${updated.reportRef} marked ${updated.status}`,
        message: parsed.data.resolutionNotes || `Head Admin updated issue status to ${updated.status}.`,
        linkPath: '/regional',
      });

      res.json({ issue: updated });
    } catch (err) {
      handleRouteError(res, err, 'Could not update issue report.');
    }
  });

  // ── 7. Silence unused warning helper check ──────────────────────────────────
  void gte;
}
