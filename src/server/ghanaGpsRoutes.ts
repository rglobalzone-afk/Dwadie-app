import type { Express, Response } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  customerProfiles,
  deliveryJobs,
  drivers,
  gpsEvents,
  notifications,
  orderStatusEvents,
  parentOrders,
  traderSubOrders,
  vehicles,
} from '../db/schema.ts';
import {
  getGhanaGpsRegionHint,
  haversineDistanceKm,
  isValidGhanaPostGps,
  isWithinGhanaBounds,
  normalizeGhanaPostGps,
} from '../lib/ghanaGps.ts';
import { type AuthRequest, logAuditEvent, requireAuth, requireRoles } from './security.ts';

interface GpsRouteDeps {
  generateRef: (prefix: string) => Promise<string>;
  handleRouteError: (res: Response, err: unknown, fallback: string) => void;
}

const uuidSchema = z.string().uuid();

const ALLOWED_JOB_STATUSES = [
  'AWAITING_FLEET_COLLECTION',
  'ASSIGNED',
  'IN_TRANSIT',
  'ARRIVED_AT_DELIVERY_POINT',
  'OUT_FOR_HOME_DELIVERY',
  'COMPLETED',
  'FAILED',
] as const;

export function registerGhanaGpsRoutes(app: Express, deps: GpsRouteDeps) {
  const { generateRef, handleRouteError } = deps;

  // ── 1. Customer saves/updates GhanaPost GPS Digital Address & real coords ──
  app.post('/api/customer/gps-address', requireRoles('CUSTOMER'), async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        ghanaPostGps: z.string().trim().max(24).optional().default(''),
        gpsLat: z.number().min(-90).max(90).nullable().optional(),
        gpsLng: z.number().min(-180).max(180).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check your GPS address details.' });
        return;
      }

      const customer = req.actor!.customerProfile;
      if (!customer) {
        res.status(404).json({ error: 'Customer profile not found.' });
        return;
      }

      const normalizedGps = normalizeGhanaPostGps(parsed.data.ghanaPostGps);
      if (normalizedGps && !isValidGhanaPostGps(normalizedGps)) {
        res.status(400).json({
          error: 'Enter a valid GhanaPost GPS Digital Address (e.g. GA-183-8164 or AK-402-9821).',
        });
        return;
      }

      const hasLat = typeof parsed.data.gpsLat === 'number';
      const hasLng = typeof parsed.data.gpsLng === 'number';
      if (hasLat !== hasLng) {
        res.status(400).json({ error: 'Provide both latitude and longitude together.' });
        return;
      }
      if (hasLat && hasLng && !isWithinGhanaBounds(parsed.data.gpsLat!, parsed.data.gpsLng!)) {
        res.status(400).json({
          error: 'Captured GPS coordinates appear to be outside Ghana. Please confirm your location or enter your GhanaPost GPS code manually.',
        });
        return;
      }

      const patch: Partial<typeof customerProfiles.$inferInsert> = {
        ghanaPostGps: normalizedGps,
        updatedAt: new Date(),
      };
      if (hasLat && hasLng) {
        patch.gpsLat = parsed.data.gpsLat!;
        patch.gpsLng = parsed.data.gpsLng!;
      }

      await db.update(customerProfiles).set(patch).where(eq(customerProfiles.id, customer.id));

      res.json({
        ok: true,
        ghanaPostGps: normalizedGps,
        regionHint: getGhanaGpsRegionHint(normalizedGps),
        gpsLat: hasLat ? parsed.data.gpsLat! : customer.gpsLat ?? null,
        gpsLng: hasLng ? parsed.data.gpsLng! : customer.gpsLng ?? null,
      });
    } catch (err) {
      handleRouteError(res, err, 'Could not save GhanaPost GPS address.');
    }
  });

  // ── 2. Order GPS Delivery Tracking (Customer owning order, Staff, Head Admin) ──
  app.get('/api/orders/:orderId/gps-tracking', requireAuth, async (req: AuthRequest, res) => {
    try {
      const idParsed = uuidSchema.safeParse(req.params.orderId);
      if (!idParsed.success) {
        res.status(400).json({ error: 'Invalid order ID.' });
        return;
      }

      const actor = req.actor!;
      const [order] = await db
        .select()
        .from(parentOrders)
        .where(eq(parentOrders.id, idParsed.data))
        .limit(1);

      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isStaff =
        actor.role === 'MAIN_HEAD_ADMIN' ||
        actor.role === 'REGIONAL_MANAGER' ||
        actor.role === 'COLLECTION_POINT_ADMIN' ||
        actor.role === 'DELIVERY_POINT_ADMIN';

      if (actor.role === 'CUSTOMER') {
        if (!actor.customerProfile || order.customerId !== actor.customerProfile.id) {
          res.status(403).json({ error: 'You can only track your own orders.' });
          return;
        }
      } else if (!isStaff) {
        res.status(403).json({ error: 'Access denied for order tracking.' });
        return;
      }

      const [jobs, events] = await Promise.all([
        db
          .select()
          .from(deliveryJobs)
          .where(eq(deliveryJobs.parentOrderId, order.id))
          .orderBy(desc(deliveryJobs.updatedAt)),
        db
          .select()
          .from(orderStatusEvents)
          .where(eq(orderStatusEvents.parentOrderId, order.id))
          .orderBy(desc(orderStatusEvents.createdAt))
          .limit(20),
      ]);

      const vehicleIds = Array.from(new Set(jobs.map((j) => j.vehicleId).filter((v): v is string => Boolean(v))));
      const driverIds = Array.from(new Set(jobs.map((j) => j.driverId).filter((d): d is string => Boolean(d))));

      const [vehRows, drvRows, pingRows] = await Promise.all([
        vehicleIds.length
          ? db.select().from(vehicles).where(inArray(vehicles.id, vehicleIds))
          : Promise.resolve([]),
        driverIds.length
          ? db
              .select({
                id: drivers.id,
                staffCode: drivers.staffCode,
                fullName: drivers.fullName,
                phone: drivers.phone,
                availability: drivers.availability,
              })
              .from(drivers)
              .where(inArray(drivers.id, driverIds))
          : Promise.resolve([]),
        vehicleIds.length
          ? db
              .select()
              .from(gpsEvents)
              .where(and(inArray(gpsEvents.vehicleId, vehicleIds), eq(gpsEvents.consentVerified, true)))
              .orderBy(desc(gpsEvents.recordedAt))
              .limit(15)
          : Promise.resolve([]),
      ]);

      const vehMap = new Map(vehRows.map((v) => [v.id, v]));
      const drvMap = new Map(drvRows.map((d) => [d.id, d]));

      const latestPing = pingRows[0] ?? null;
      const destLat = order.snapshotGpsLat ?? null;
      const destLng = order.snapshotGpsLng ?? null;
      const distanceKm =
        latestPing && destLat != null && destLng != null
          ? haversineDistanceKm(latestPing.lat, latestPing.lng, destLat, destLng)
          : null;

      res.json({
        order: {
          id: order.id,
          orderRef: order.orderRef,
          status: order.status,
          deliveryMethod: order.deliveryMethod,
          serviceLevel: order.serviceLevel,
          snapshotRegionName: order.snapshotRegionName,
          snapshotCityName: order.snapshotCityName,
          snapshotAreaName: order.snapshotAreaName,
          snapshotStreetAddress: order.snapshotStreetAddress,
          snapshotGhanaPostGps: order.snapshotGhanaPostGps || '',
          ghanaGpsRegionHint: getGhanaGpsRegionHint(order.snapshotGhanaPostGps),
          snapshotGpsLat: destLat,
          snapshotGpsLng: destLng,
          snapshotDeliveryPointName: order.snapshotDeliveryPointName,
          snapshotDeliveryCode: order.snapshotDeliveryCode,
          snapshotDeliveryPointAddress: order.snapshotDeliveryPointAddress,
          deliveryOtpConfirmedAt: order.deliveryOtpConfirmedAt,
        },
        jobs: jobs.map((j) => {
          const v = j.vehicleId ? vehMap.get(j.vehicleId) : undefined;
          const d = j.driverId ? drvMap.get(j.driverId) : undefined;
          return {
            id: j.id,
            jobCode: j.jobCode,
            status: j.status,
            deliveryMethod: j.deliveryMethod,
            serviceLevel: j.serviceLevel,
            failureReason: j.failureReason,
            updatedAt: j.updatedAt,
            vehicle: v
              ? { id: v.id, vehicleCode: v.vehicleCode, plateNumber: v.plateNumber, vehicleType: v.vehicleType }
              : null,
            driver: d
              ? { id: d.id, staffCode: d.staffCode, fullName: d.fullName, phone: d.phone }
              : null,
          };
        }),
        latestGpsPing: latestPing
          ? {
              id: latestPing.id,
              lat: latestPing.lat,
              lng: latestPing.lng,
              speedKmh: latestPing.speedKmh,
              heading: latestPing.heading,
              recordedAt: latestPing.recordedAt,
              distanceRemainingKm: distanceKm,
            }
          : null,
        recentPings: pingRows.slice(0, 8).map((p) => ({
          id: p.id,
          lat: p.lat,
          lng: p.lng,
          speedKmh: p.speedKmh,
          recordedAt: p.recordedAt,
        })),
        timeline: events.map((ev) => ({
          id: ev.id,
          newStatus: ev.newStatus,
          notes: ev.notes,
          actingRole: ev.actingRole,
          facilityCode: ev.facilityCode,
          createdAt: ev.createdAt,
        })),
      });
    } catch (err) {
      handleRouteError(res, err, 'Could not load GPS delivery tracking.');
    }
  });

  // ── 3. List Orders Eligible for Fleet Dispatch (Head Admin) ───────────────
  app.get('/api/admin/fleet/dispatchable-orders', requireRoles('MAIN_HEAD_ADMIN'), async (_req, res) => {
    try {
      const subRows = await db
        .select({
          subOrderId: traderSubOrders.id,
          subOrderRef: traderSubOrders.subOrderRef,
          parentOrderId: traderSubOrders.parentOrderId,
          status: traderSubOrders.status,
          assignedCollectionCentreId: traderSubOrders.assignedCollectionCentreId,
          orderRef: parentOrders.orderRef,
          deliveryMethod: parentOrders.deliveryMethod,
          serviceLevel: parentOrders.serviceLevel,
          snapshotRegionName: parentOrders.snapshotRegionName,
          snapshotCityName: parentOrders.snapshotCityName,
          snapshotAreaName: parentOrders.snapshotAreaName,
          snapshotGhanaPostGps: parentOrders.snapshotGhanaPostGps,
          snapshotDeliveryPointId: parentOrders.snapshotDeliveryPointId,
          snapshotDeliveryPointName: parentOrders.snapshotDeliveryPointName,
          paymentStatus: parentOrders.paymentStatus,
        })
        .from(traderSubOrders)
        .innerJoin(parentOrders, eq(traderSubOrders.parentOrderId, parentOrders.id))
        .where(eq(parentOrders.paymentStatus, 'CONFIRMED'))
        .orderBy(desc(traderSubOrders.createdAt))
        .limit(80);

      res.json({ orders: subRows });
    } catch (err) {
      handleRouteError(res, err, 'Could not load dispatchable orders.');
    }
  });

  // ── 4. Create / Assign Delivery Job to Vehicle & Rider ────────────────────
  app.post('/api/admin/fleet/jobs', requireRoles('MAIN_HEAD_ADMIN'), async (req: AuthRequest, res) => {
    try {
      const schema = z.object({
        subOrderId: z.string().uuid('Select a paid order to dispatch.'),
        vehicleId: z.string().uuid('Select a fleet vehicle.'),
        driverId: z.string().uuid('Select a rider / driver.'),
        status: z.enum(ALLOWED_JOB_STATUSES).default('ASSIGNED'),
        notes: z.string().trim().max(240).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check dispatch inputs.' });
        return;
      }

      const [sub] = await db.select().from(traderSubOrders).where(eq(traderSubOrders.id, parsed.data.subOrderId)).limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Order item not found.' });
        return;
      }
      const [parent] = await db.select().from(parentOrders).where(eq(parentOrders.id, sub.parentOrderId)).limit(1);
      const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, parsed.data.vehicleId)).limit(1);
      const [drv] = await db.select().from(drivers).where(eq(drivers.id, parsed.data.driverId)).limit(1);
      if (!parent || !veh || !drv) {
        res.status(400).json({ error: 'Selected order, vehicle, or rider could not be found.' });
        return;
      }

      const [existingJob] = await db
        .select()
        .from(deliveryJobs)
        .where(eq(deliveryJobs.subOrderId, sub.id))
        .limit(1);

      const now = new Date();
      let job: typeof deliveryJobs.$inferSelect;
      if (existingJob) {
        const [updated] = await db
          .update(deliveryJobs)
          .set({
            vehicleId: veh.id,
            driverId: drv.id,
            status: parsed.data.status,
            updatedAt: now,
          })
          .where(eq(deliveryJobs.id, existingJob.id))
          .returning();
        job = updated;
      } else {
        const jobCode = await generateRef('JOB');
        const [created] = await db
          .insert(deliveryJobs)
          .values({
            jobCode,
            subOrderId: sub.id,
            parentOrderId: parent.id,
            originCollectionCentreId: sub.assignedCollectionCentreId ?? null,
            destinationDeliveryPointId: parent.snapshotDeliveryPointId ?? null,
            deliveryMethod: parent.deliveryMethod,
            serviceLevel: parent.serviceLevel,
            vehicleId: veh.id,
            driverId: drv.id,
            status: parsed.data.status,
          })
          .returning();
        job = created;
      }

      const [cust] = await db
        .select({ userId: customerProfiles.userId, marketId: customerProfiles.marketId })
        .from(customerProfiles)
        .where(eq(customerProfiles.id, parent.customerId))
        .limit(1);

      await Promise.all([
        db
          .update(drivers)
          .set({
            availability:
              parsed.data.status === 'COMPLETED' || parsed.data.status === 'FAILED' ? 'AVAILABLE' : 'ON_ROUTE',
            assignedVehicleId: veh.id,
          })
          .where(eq(drivers.id, drv.id)),
        db
          .update(vehicles)
          .set({
            status:
              parsed.data.status === 'COMPLETED' || parsed.data.status === 'FAILED' ? 'AVAILABLE' : 'ON_ROUTE',
          })
          .where(eq(vehicles.id, veh.id)),
        db.insert(orderStatusEvents).values({
          parentOrderId: parent.id,
          subOrderId: sub.id,
          customerMarketId: cust?.marketId || parent.orderRef,
          previousStatus: existingJob?.status ?? parent.status,
          newStatus: parsed.data.status,
          actingUserId: req.actor!.userId,
          actingRole: req.actor!.role,
          facilityCode: parent.snapshotDeliveryCode ?? null,
          notes:
            parsed.data.notes ||
            `Assigned to ${drv.fullName} (${drv.staffCode}) · Vehicle ${veh.plateNumber} (${job.jobCode})`,
        }),
      ]);

      if (cust) {
        await db.insert(notifications).values({
          userId: cust.userId,
          title: `Rider assigned for ${parent.orderRef}`,
          message: `${drv.fullName} (${veh.plateNumber}) is assigned to deliver your order (${job.jobCode}). Open Orders to track live Ghana GPS updates.`,
          channel: 'IN_APP',
          linkPath: '/orders',
        });
      }

      await logAuditEvent({
        actorUserId: req.actor!.userId,
        actorEmail: req.actor!.email,
        actorRole: req.actor!.role,
        action: 'FLEET_DELIVERY_JOB_ASSIGNED',
        entityType: 'delivery_jobs',
        entityId: job.jobCode,
        newValue: { orderRef: parent.orderRef, vehicle: veh.plateNumber, driver: drv.staffCode, status: job.status },
      });

      res.status(existingJob ? 200 : 201).json({ job });
    } catch (err) {
      handleRouteError(res, err, 'Could not assign delivery job.');
    }
  });

  // ── 5. Advance Delivery Job Status (Head Admin / Ops Admins) ──────────────
  app.post(
    '/api/admin/fleet/jobs/:jobId/status',
    requireRoles('MAIN_HEAD_ADMIN', 'COLLECTION_POINT_ADMIN', 'DELIVERY_POINT_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const idParsed = uuidSchema.safeParse(req.params.jobId);
        if (!idParsed.success) {
          res.status(400).json({ error: 'Invalid delivery job ID.' });
          return;
        }
        const parsed = z
          .object({
            status: z.enum(ALLOWED_JOB_STATUSES),
            notes: z.string().trim().max(240).optional().default(''),
            failureReason: z.string().trim().max(240).optional().default(''),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid delivery status update.' });
          return;
        }

        const [job] = await db.select().from(deliveryJobs).where(eq(deliveryJobs.id, idParsed.data)).limit(1);
        if (!job) {
          res.status(404).json({ error: 'Delivery job not found.' });
          return;
        }

        const [updated] = await db
          .update(deliveryJobs)
          .set({
            status: parsed.data.status,
            failureReason: parsed.data.status === 'FAILED' ? parsed.data.failureReason || parsed.data.notes : null,
            updatedAt: new Date(),
          })
          .where(eq(deliveryJobs.id, job.id))
          .returning();

        const isTerminal = parsed.data.status === 'COMPLETED' || parsed.data.status === 'FAILED';
        if (job.driverId && isTerminal) {
          await db.update(drivers).set({ availability: 'AVAILABLE' }).where(eq(drivers.id, job.driverId));
        }
        if (job.vehicleId && isTerminal) {
          await db.update(vehicles).set({ status: 'AVAILABLE' }).where(eq(vehicles.id, job.vehicleId));
        }

        const [parent] = await db.select().from(parentOrders).where(eq(parentOrders.id, job.parentOrderId)).limit(1);
        const [cust] = parent
          ? await db
              .select({ userId: customerProfiles.userId, marketId: customerProfiles.marketId })
              .from(customerProfiles)
              .where(eq(customerProfiles.id, parent.customerId))
              .limit(1)
          : [];

        await db.insert(orderStatusEvents).values({
          parentOrderId: job.parentOrderId,
          subOrderId: job.subOrderId,
          customerMarketId: cust?.marketId || parent?.orderRef || 'UNKNOWN',
          previousStatus: job.status,
          newStatus: parsed.data.status,
          actingUserId: req.actor!.userId,
          actingRole: req.actor!.role,
          notes: parsed.data.notes || `Delivery job ${job.jobCode} updated to ${parsed.data.status.replace(/_/g, ' ')}.`,
        });

        if (parent && cust) {
          await db.insert(notifications).values({
            userId: cust.userId,
            title: `Delivery update: ${parent.orderRef}`,
            message: `Status: ${parsed.data.status.replace(/_/g, ' ')}${parsed.data.notes ? ` — ${parsed.data.notes}` : ''}`,
            channel: 'IN_APP',
            linkPath: '/orders',
          });
        }

        res.json({ job: updated });
      } catch (err) {
        handleRouteError(res, err, 'Could not update delivery job status.');
      }
    },
  );

  // ── 6. Consent-Verified Live GPS Ping (Head Admin / Ops Staff) ────────────
  app.post(
    '/api/admin/fleet/gps-ping',
    requireRoles('MAIN_HEAD_ADMIN', 'COLLECTION_POINT_ADMIN', 'DELIVERY_POINT_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          vehicleId: z.string().uuid('Select a vehicle.'),
          driverId: z.string().uuid().optional().nullable(),
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
          speedKmh: z.number().min(0).max(200).optional().nullable(),
          heading: z.number().min(0).max(360).optional().nullable(),
          consentVerified: z.literal(true, {
            message: 'Confirm that live GPS location consent has been granted.',
          }),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid GPS ping.' });
          return;
        }
        if (!isWithinGhanaBounds(parsed.data.lat, parsed.data.lng)) {
          res.status(400).json({
            error: 'GPS coordinates are outside Ghana bounds (lat 4.5–11.4, lng -3.5–1.4).',
          });
          return;
        }

        const [veh] = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.id, parsed.data.vehicleId)).limit(1);
        if (!veh) {
          res.status(404).json({ error: 'Selected vehicle not found.' });
          return;
        }

        const [event] = await db
          .insert(gpsEvents)
          .values({
            vehicleId: parsed.data.vehicleId,
            driverId: parsed.data.driverId ?? null,
            lat: parsed.data.lat,
            lng: parsed.data.lng,
            speedKmh: parsed.data.speedKmh ?? null,
            heading: parsed.data.heading ?? null,
            consentVerified: true,
          })
          .returning();

        res.status(201).json({ event });
      } catch (err) {
        handleRouteError(res, err, 'Could not record GPS ping.');
      }
    },
  );
}
