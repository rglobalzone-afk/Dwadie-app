import type { Server as HttpServer } from 'http';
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
import { detectRestrictedContactInfo } from '../lib/contactGuard.ts';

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

async function getActivationFee(): Promise<string> {
  try {
    const [row] = await db
      .select({ fee: platformSettings.customerActivationFee })
      .from(platformSettings)
      .where(eq(platformSettings.id, 1))
      .limit(1);
    return row?.fee ?? '5.00';
  } catch {
    return '5.00';
  }
}

async function checkTraderCanCommunicate(userId: string): Promise<{ allowed: boolean; message?: string }> {
  const [userRow] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow || userRow.role !== 'TRADER') return { allowed: true };
  const [trader] = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, userId)).limit(1);
  const [settings] = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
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

export function attachLiveWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (ws) => {
    let joinedSessionId: string | null = null;
    let clientMeta: RoomClient | null = null;

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          sessionId?: string;
          userId?: string;
          displayName?: string;
          role?: 'HOST' | 'CUSTOMER';
          marketId?: string | null;
          body?: string;
          kind?: string;
          productId?: string;
          targetUserId?: string;
        };

        // Read-only observer mode for guests & unactivated customers to watch live public activity
        if (msg.type === 'room:observe' && msg.sessionId) {
          const [session] = await db
            .select({ id: liveSessions.id })
            .from(liveSessions)
            .where(eq(liveSessions.id, msg.sessionId))
            .limit(1);
          if (!session) {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'NOT_FOUND', message: 'Live session not found.' } }));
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
          try {
            await db
              .update(liveSessions)
              .set({
                viewerCount: presence.viewerCount,
                registeredViewerCount: presence.registeredViewerCount,
                guestViewerCount: presence.guestViewerCount,
              })
              .where(eq(liveSessions.id, joinedSessionId));
          } catch {
            // ignore transient observer count write error
          }
          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
          return;
        }

        if (msg.type === 'room:join' && msg.sessionId && msg.userId && msg.displayName) {
          const [dbUser] = await db
            .select({ id: users.id, role: users.role, fullName: users.fullName, status: users.status })
            .from(users)
            .where(eq(users.id, msg.userId))
            .limit(1);

          if (!dbUser || dbUser.status !== 'ACTIVE') {
            ws.send(JSON.stringify({ event: 'room:error', payload: { code: 'UNAUTHORIZED', message: 'Valid account required.' } }));
            return;
          }

          const verifiedRole: 'HOST' | 'CUSTOMER' =
            dbUser.role === 'TRADER' || dbUser.role === 'MAIN_HEAD_ADMIN' ? 'HOST' : 'CUSTOMER';

          let verifiedMarketId: string | null = msg.marketId ?? null;
          if (verifiedRole === 'CUSTOMER') {
            const [cp] = await db
              .select({ marketId: customerProfiles.marketId, isActivated: customerProfiles.isActivated })
              .from(customerProfiles)
              .where(eq(customerProfiles.userId, dbUser.id))
              .limit(1);

            if (!cp || !cp.isActivated) {
              const fee = await getActivationFee();
              ws.send(
                JSON.stringify({
                  event: 'room:error',
                  payload: {
                    code: 'ACTIVATION_REQUIRED',
                    activationFee: fee,
                    message: `Complete your one-time customer activation fee (GH₵ ${Number(fee).toFixed(2)}) to join live conversations, participate, and place orders.`,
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
            userId: dbUser.id,
            displayName: dbUser.fullName,
            role: verifiedRole,
            marketId: verifiedMarketId,
          };

          if (!rooms.has(joinedSessionId)) {
            rooms.set(joinedSessionId, new Set());
          }
          rooms.get(joinedSessionId)!.add(clientMeta);

          const presence = buildPresencePayload(rooms.get(joinedSessionId));
          await db
            .update(liveSessions)
            .set({
              viewerCount: presence.viewerCount,
              registeredViewerCount: presence.registeredViewerCount,
              guestViewerCount: presence.guestViewerCount,
            })
            .where(eq(liveSessions.id, joinedSessionId));

          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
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

        if (msg.type === 'room:chat' && msg.body && msg.body.trim()) {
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
          const [saved] = await db
            .insert(liveMessages)
            .values({
              sessionId: joinedSessionId,
              senderUserId: clientMeta.userId,
              senderName: clientMeta.displayName,
              senderRole: clientMeta.role === 'HOST' ? 'TRADER' : 'CUSTOMER',
              senderMarketId: clientMeta.marketId,
              kind: msg.kind || 'CHAT',
              body: cleanBody,
              isPrivateToHost,
            })
            .returning();

          if (isPrivateToHost) {
            // Only sender and host see bargain offers — never broadcast to observers or other customers
            const clients = rooms.get(joinedSessionId);
            if (clients) {
              const serialized = JSON.stringify({ event: 'message:created', payload: saved });
              for (const c of clients) {
                if (c.role === 'HOST' || (c.role !== 'OBSERVER' && c.userId === clientMeta.userId)) {
                  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(serialized);
                }
              }
            }
          } else {
            broadcastToRoom(joinedSessionId, 'message:created', saved);
          }
          return;
        }

        if (msg.type === 'room:reaction' && msg.body) {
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
          await db
            .update(voiceSessions)
            .set({ lastHeartbeatAt: new Date(), disconnectedAt: null })
            .where(
              and(
                eq(voiceSessions.sessionId, joinedSessionId),
                eq(voiceSessions.customerUserId, clientMeta.userId),
              ),
            );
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
            await db
              .update(liveSessions)
              .set({
                viewerCount: presence.viewerCount,
                registeredViewerCount: presence.registeredViewerCount,
                guestViewerCount: presence.guestViewerCount,
              })
              .where(eq(liveSessions.id, joinedSessionId));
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
            // ignore transient close error
          }
          broadcastToRoom(joinedSessionId, 'presence:updated', presence);
        }
      }
    });
  });
}
