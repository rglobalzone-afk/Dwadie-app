import type { Server as HttpServer } from 'http';
import { randomUUID } from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  liveSessions,
  liveParticipants,
  liveMessages,
  users,
  customerProfiles,
  traderProfiles,
  platformSettings,
  auditEvents,
  voiceSessions,
} from '../db/schema.ts';
import { computeTraderSubscriptionState } from './subscriptions.ts';
import {
  isMissingTableOrColumnError,
  loadPlatformSettingsSafe,
  loadTraderByUserIdSafe,
  updateViewerCountsSafe,
} from '../db/ensureSchema.ts';
import { detectRestrictedContactInfo } from '../lib/contactGuard.ts';
import {
  isAllowedOriginHeader,
  resolveActorFromRequest,
  verifySessionToken,
  loadActorByUserId,
  type AuthenticatedActor,
} from './security.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import type { IncomingMessage } from 'http';

interface RoomClient {
  ws: WebSocket;
  userId: string;
  displayName: string;
  role: 'HOST' | 'CUSTOMER' | 'OBSERVER';
  marketId: string | null;
}

const rooms = new Map<string, Set<RoomClient>>();
const contactViolationCounts = new Map<string, number>();

export function broadcastToRoom(sessionId: string, event: string, payload: unknown): void {
  const clients = rooms.get(sessionId);
  if (!clients) return;
  const serialized = JSON.stringify({ event, payload, ts: new Date().toISOString() });
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

export function sendToUserInRoom(sessionId: string, userId: string, event: string, payload: unknown): void {
  const clients = rooms.get(sessionId);
  if (!clients) return;
  const serialized = JSON.stringify({ event, payload, ts: new Date().toISOString() });
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function buildPresencePayload(set: Set<RoomClient> | undefined) {
  const list = set ? Array.from(set) : [];
  const activeParticipants = list.filter((c) => c.role !== 'OBSERVER');
  const observerCount = list.length - activeParticipants.length;
  const registeredViewerCount = activeParticipants.filter((c) => c.role === 'CUSTOMER').length;
  return {
    viewerCount: list.length,
    activeCount: activeParticipants.length,
    observerCount,
    registeredViewerCount,
    guestViewerCount: observerCount,
    participants: activeParticipants.map((c) => ({
      userId: c.userId,
      displayName: c.displayName,
      role: c.role,
      marketId: c.marketId,
    })),
  };
}

async function getActivationConfig(): Promise<{ fee: string; feeEnabled: boolean }> {
  try {
    const [row] = await db
      .select({
        fee: platformSettings.customerActivationFee,
        feeEnabled: platformSettings.customerActivationFeeEnabled,
      })
      .from(platformSettings)
      .where(eq(platformSettings.id, 1))
      .limit(1);
    return {
      fee: row?.fee ?? '5.00',
      feeEnabled: Boolean(row?.feeEnabled),
    };
  } catch {
    return { fee: '5.00', feeEnabled: false };
  }
}

async function getActivationFee(): Promise<string> {
  const cfg = await getActivationConfig();
  return cfg.fee;
}

async function checkTraderCanCommunicate(userId: string): Promise<{ allowed: boolean; message?: string }> {
  const [userRow] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow || userRow.role !== 'TRADER') return { allowed: true };
  const trader = await loadTraderByUserIdSafe(userId);
  const settings = await loadPlatformSettingsSafe({ createIfMissing: false });
  if (!trader || !settings) return { allowed: false, message: 'Trader profile unavailable.' };
  const sub = computeTraderSubscriptionState(trader, settings);
  if (sub.isRestricted) {
    return {
      allowed: false,
      message: sub.bannerMessage || `Daily pay-as-you-go pass (${settings.currencySymbol} ${sub.dailyRate}/day) required to reply to customers.`,
    };
  }
  return { allowed: true };
}

async function resolveActorForWebSocket(
  upgradeReq: IncomingMessage,
  authToken?: string,
): Promise<AuthenticatedActor | null> {
  // 1. Prefer verified token passed explicitly (handles iframe cookie blocking & Capacitor mobile apps)
  if (typeof authToken === 'string' && authToken.trim()) {
    const token = authToken.trim();
    const sessionPayload = verifySessionToken(token);
    if (sessionPayload) {
      const actor = await loadActorByUserId(sessionPayload.userId);
      if (actor && actor.status === 'ACTIVE') return actor;
    }
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const [byUid] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.firebaseUid, decoded.uid))
        .limit(1);
      if (byUid) {
        const actor = await loadActorByUserId(byUid.id);
        if (actor && actor.status === 'ACTIVE') return actor;
      }
      if (decoded.email) {
        const [byEmail] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, decoded.email.toLowerCase()))
          .limit(1);
        if (byEmail) {
          const actor = await loadActorByUserId(byEmail.id);
          if (actor && actor.status === 'ACTIVE') return actor;
        }
      }
    } catch {
      // Fall through to cookie verification
    }
  }

  // 2. Fall back to HttpOnly session cookie attached to the upgrade request
  return resolveActorFromRequest(upgradeReq as unknown as Parameters<typeof resolveActorFromRequest>[0]);
}

function isWithinWsWindow(timestamps: number[], windowMs: number, maxCount: number): boolean {
  const now = Date.now();
  while (timestamps.length > 0 && timestamps[0] <= now - windowMs) {
    timestamps.shift();
  }
  if (timestamps.length >= maxCount) return false;
  timestamps.push(now);
  return true;
}

export function attachLiveWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({
    server,
    path: '/ws/live',
    maxPayload: 8 * 1024,
    verifyClient: (info, done) => {
      const host = (info.req.headers['x-forwarded-host'] as string | undefined) || info.req.headers.host;
      if (!isAllowedOriginHeader(info.origin, host)) {
        done(false, 403, 'Forbidden origin');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', (ws, upgradeReq) => {
    let joinedSessionId: string | null = null;
    let clientMeta: RoomClient | null = null;
    const chatTimestamps: number[] = [];
    const reactionTimestamps: number[] = [];

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          sessionId?: string;
          authToken?: string;
          userId?: string;
          displayName?: string;
          role?: 'HOST' | 'CUSTOMER';
          marketId?: string | null;
          body?: string;
          kind?: string;
          clientMessageId?: string;
          productId?: string;
          targetUserId?: string;
        };

        // Read-only observer mode for guests & unactivated customers to watch live public activity
        if (msg.type === 'room:observe' && typeof msg.sessionId === 'string' && msg.sessionId.trim()) {
          const [session] = await db
            .select({ id: liveSessions.id })
            .from(liveSessions)
            .where(eq(liveSessions.id, msg.sessionId))
            .limit(1);
          if (!session) {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'NOT_FOUND', message: 'Live session not found.' } }));
            return;
          }

          const roomSet = rooms.get(msg.sessionId);
          if (roomSet && roomSet.size >= 1000) {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'ROOM_FULL', message: 'This live room is currently full. Please try again shortly.' } }));
            return;
          }

          joinedSessionId = msg.sessionId;
          clientMeta = {
            ws,
            userId: `observer-${Math.random().toString(36).slice(2, 10)}`,
            displayName: 'Preview Viewer',
            role: 'OBSERVER',
            marketId: null,
          };

          if (!rooms.has(joinedSessionId)) {
            rooms.set(joinedSessionId, new Set());
          }
          rooms.get(joinedSessionId)!.add(clientMeta);

          const presence = buildPresencePayload(rooms.get(joinedSessionId));
          await updateViewerCountsSafe(
            joinedSessionId,
            presence.viewerCount,
            presence.registeredViewerCount,
            presence.guestViewerCount,
          );
          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
          return;
        }

        if (msg.type === 'room:join' && typeof msg.sessionId === 'string' && msg.sessionId.trim()) {
          const actor = await resolveActorForWebSocket(upgradeReq, msg.authToken);
          if (!actor || actor.status !== 'ACTIVE') {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'UNAUTHORIZED', message: 'Please sign in again to join this live room.' } }));
            return;
          }

          const [session] = await db
            .select({ id: liveSessions.id, traderId: liveSessions.traderId })
            .from(liveSessions)
            .where(eq(liveSessions.id, msg.sessionId))
            .limit(1);
          if (!session) {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'NOT_FOUND', message: 'Live session not found.' } }));
            return;
          }

          // Only grant HOST to the owning trader of this session or the Main Head Admin
          const isSessionHost =
            actor.role === 'MAIN_HEAD_ADMIN' ||
            (actor.role === 'TRADER' && Boolean(actor.traderProfile?.id) && actor.traderProfile!.id === session.traderId);
          const verifiedRole: 'HOST' | 'CUSTOMER' = isSessionHost ? 'HOST' : 'CUSTOMER';

          let verifiedMarketId: string | null = isSessionHost
            ? actor.traderProfile?.marketId ?? null
            : actor.customerProfile?.marketId ?? actor.traderProfile?.marketId ?? null;

          if (!isSessionHost && actor.role !== 'TRADER') {
            const [cp] = await db
              .select({ marketId: customerProfiles.marketId, isActivated: customerProfiles.isActivated })
              .from(customerProfiles)
              .where(eq(customerProfiles.userId, actor.userId))
              .limit(1);
            const actCfg = await getActivationConfig();

            if (!cp || (actCfg.feeEnabled && !cp.isActivated)) {
              ws.send(
                JSON.stringify({
                  event: 'room:error',
                  payload: {
                    code: 'ACTIVATION_REQUIRED',
                    activationFee: actCfg.fee,
                    message: actCfg.feeEnabled
                      ? `Complete your one-time customer activation fee (GH₵ ${Number(actCfg.fee).toFixed(2)}) to join live conversations, participate, and place orders.`
                      : 'Sign in with a registered customer account to join live conversations.',
                  },
                }),
              );
              return;
            }
            verifiedMarketId = cp.marketId;
          }

          // Clean up prior observer slot if upgrading from preview to activated participant
          if (joinedSessionId && clientMeta && rooms.has(joinedSessionId)) {
            rooms.get(joinedSessionId)!.delete(clientMeta);
          }

          joinedSessionId = msg.sessionId;
          clientMeta = {
            ws,
            userId: actor.userId,
            displayName: actor.fullName,
            role: verifiedRole,
            marketId: verifiedMarketId,
          };

          if (!rooms.has(joinedSessionId)) {
            rooms.set(joinedSessionId, new Set());
          }
          rooms.get(joinedSessionId)!.add(clientMeta);

          const presence = buildPresencePayload(rooms.get(joinedSessionId));
          await updateViewerCountsSafe(
            joinedSessionId,
            presence.viewerCount,
            presence.registeredViewerCount,
            presence.guestViewerCount,
          );

          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
          return;
        }

        if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'pong' }));
          }
          return;
        }

        if (!joinedSessionId || !clientMeta) return;

        // Strictly block ALL interactive / mutating actions for read-only observers
        if (clientMeta.role === 'OBSERVER') {
          const fee = await getActivationFee();
          ws.send(
            JSON.stringify({
              event: 'room:error',
              payload: {
                code: 'ACTIVATION_REQUIRED',
                activationFee: fee,
                message: `Activate your account once (GH₵ ${Number(fee).toFixed(2)}) to participate in live rooms, chat with traders, or place orders.`,
              },
            }),
          );
          return;
        }

        // Strictly block restricted traders (expired past grace period) from communicating or reacting
        if (clientMeta.role === 'HOST' && (msg.type === 'room:chat' || msg.type === 'room:reaction')) {
          const check = await checkTraderCanCommunicate(clientMeta.userId);
          if (!check.allowed) {
            ws.send(
              JSON.stringify({
                event: 'room:error',
                payload: {
                  code: 'TRADER_SUBSCRIPTION_REQUIRED',
                  message: check.message,
                },
              }),
            );
            return;
          }
        }

        if (msg.type === 'room:chat' && typeof msg.body === 'string' && msg.body.trim()) {
          if (!isWithinWsWindow(chatTimestamps, 10_000, 12)) {
            ws.send(
              JSON.stringify({
                event: 'room:error',
                payload: { code: 'RATE_LIMITED', message: 'You are sending messages too fast. Please wait a moment.' },
              }),
            );
            return;
          }
          const cleanBody = msg.body.trim().slice(0, 500);
          const guard = detectRestrictedContactInfo(cleanBody);
          if (guard.blocked) {
            const key = `${joinedSessionId}:${clientMeta.userId}`;
            const count = (contactViolationCounts.get(key) || 0) + 1;
            contactViolationCounts.set(key, count);

            const warningSuffix =
              count >= 2
                ? ' Repeated attempts are logged for Head Admin review and may suspend your account.'
                : ' This attempt has been logged for safety review.';

            ws.send(
              JSON.stringify({
                event: 'room:error',
                payload: {
                  code: 'CONTACT_BLOCKED',
                  category: guard.category,
                  attempts: count,
                  message: `${guard.reason}${warningSuffix}`,
                },
              }),
            );

            try {
              await db.insert(auditEvents).values({
                actorUserId: clientMeta.userId,
                actorRole: clientMeta.role === 'HOST' ? 'TRADER' : 'CUSTOMER',
                action: 'LIVE_CONTACT_BYPASS_BLOCKED',
                entityType: 'live_sessions',
                entityId: joinedSessionId,
                newValue: {
                  category: guard.category,
                  attemptNumber: count,
                  kind: msg.kind || 'CHAT',
                  marketId: clientMeta.marketId,
                },
                reason: `Blocked off-app contact sharing attempt (${guard.category})`,
              });
            } catch {
              // do not fail socket loop if audit insert fails
            }
            return;
          }

          const isPrivateToHost = msg.kind === 'BARGAIN_OFFER';
          const clientMessageId =
            typeof msg.clientMessageId === 'string'
              ? msg.clientMessageId.slice(0, 80)
              : undefined;
          const livePayload = {
            id: randomUUID(),
            clientMessageId,
            sessionId: joinedSessionId,
            senderUserId: clientMeta.userId,
            senderName: clientMeta.displayName,
            senderRole: clientMeta.role === 'HOST' ? 'TRADER' : 'CUSTOMER',
            senderMarketId: clientMeta.marketId,
            kind: msg.kind || 'CHAT',
            body: cleanBody,
            isPrivateToHost,
            createdAt: new Date().toISOString(),
          };

          // Deliver immediately so messages appear as fast as the customer sends them
          if (isPrivateToHost) {
            const clients = rooms.get(joinedSessionId);
            if (clients) {
              const serialized = JSON.stringify({ event: 'message:created', payload: livePayload });
              for (const c of clients) {
                if (c.role === 'HOST' || (c.role !== 'OBSERVER' && c.userId === clientMeta.userId)) {
                  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(serialized);
                }
              }
            }
          } else {
            broadcastToRoom(joinedSessionId, 'message:created', livePayload);
          }

          // Persist asynchronously without delaying live room delivery
          void db
            .insert(liveMessages)
            .values({
              id: livePayload.id,
              sessionId: livePayload.sessionId,
              senderUserId: livePayload.senderUserId,
              senderName: livePayload.senderName,
              senderRole: livePayload.senderRole,
              senderMarketId: livePayload.senderMarketId,
              kind: livePayload.kind,
              body: livePayload.body,
              isPrivateToHost: livePayload.isPrivateToHost,
            })
            .catch((err) => {
              console.warn('Live message async persist failed:', err instanceof Error ? err.message : String(err));
            });
          return;
        }

        if (msg.type === 'room:reaction' && typeof msg.body === 'string' && msg.body.trim()) {
          if (!isWithinWsWindow(reactionTimestamps, 5_000, 10)) return;
          broadcastToRoom(joinedSessionId, 'reaction:sent', {
            userId: clientMeta.userId,
            displayName: clientMeta.displayName,
            reaction: msg.body.slice(0, 12),
          });
          return;
        }

        if (
          (msg.type === 'room:request_speak' ||
            msg.type === 'room:request_video' ||
            msg.type === 'room:request_bargain' ||
            msg.type === 'room:raise_hand') &&
          clientMeta.role === 'CUSTOMER'
        ) {
          const updateFields: Partial<typeof liveParticipants.$inferInsert> = {};
          if (msg.type === 'room:request_speak') updateFields.speakRequested = true;
          if (msg.type === 'room:request_video') updateFields.videoRequested = true;
          if (msg.type === 'room:request_bargain') updateFields.bargainRequested = true;
          if (msg.type === 'room:raise_hand') updateFields.handRaised = true;

          await db
            .update(liveParticipants)
            .set(updateFields)
            .where(
              and(
                eq(liveParticipants.sessionId, joinedSessionId),
                eq(liveParticipants.userId, clientMeta.userId),
              ),
            );

          broadcastToRoom(joinedSessionId, 'participant:updated', {
            userId: clientMeta.userId,
            ...updateFields,
          });
          return;
        }

        if (msg.type === 'room:voice_heartbeat' && clientMeta.role === 'CUSTOMER') {
          try {
            await db
              .update(voiceSessions)
              .set({ lastHeartbeatAt: new Date(), disconnectedAt: null })
              .where(
                and(
                  eq(voiceSessions.sessionId, joinedSessionId),
                  eq(voiceSessions.customerUserId, clientMeta.userId),
                ),
              );
          } catch (hbErr) {
            if (!isMissingTableOrColumnError(hbErr)) console.warn('Voice heartbeat error:', hbErr);
          }
        }
      } catch (err) {
        console.error('WS live room error:', err);
      }
    });

    ws.on('close', async () => {
      if (joinedSessionId && clientMeta) {
        const set = rooms.get(joinedSessionId);
        if (set) {
          set.delete(clientMeta);
          const presence = buildPresencePayload(set);
          if (set.size === 0) {
            rooms.delete(joinedSessionId);
          }
          try {
            await updateViewerCountsSafe(
              joinedSessionId,
              presence.viewerCount,
              presence.registeredViewerCount,
              presence.guestViewerCount,
            );
            // Mark any active voice session from a dropped socket as RECONNECTING (grace period handled server-side)
            if (clientMeta.role === 'CUSTOMER') {
              await db
                .update(voiceSessions)
                .set({ status: 'RECONNECTING', disconnectedAt: new Date() })
                .where(
                  and(
                    eq(voiceSessions.sessionId, joinedSessionId),
                    eq(voiceSessions.customerUserId, clientMeta.userId),
                    eq(voiceSessions.status, 'ACTIVE'),
                  ),
                );
            }
          } catch {
            // ignore transient close error or missing optional voice_sessions table
          }
          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
        }
      }
    });
  });
}
