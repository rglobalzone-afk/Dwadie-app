import crypto from 'crypto';
import { EgressClient, RoomServiceClient, AccessToken, TrackSource, StreamOutput, StreamProtocol } from 'livekit-server-sdk';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  liveSessions,
  platformSettings,
  traderProfiles,
  voiceRequests,
  voiceSessions,
  voiceUsageRecords,
} from '../db/schema.ts';

export const POLITE_VOICE_REMINDER_TEXT =
  "Thank you for your question. Please let's keep our conversation brief so other customers waiting can also have their turn. Thank you for understanding.";

// ── Stream Key Encryption (AES-256-GCM, server-only) ─────────────────────────
let ephemeralEncKey: Buffer | null = null;

function getStreamEncryptionKey(): Buffer {
  const secret = (process.env['SESSION_SECRET'] || process.env['STREAM_KEY_SECRET'] || '').trim();
  if (secret.length >= 16) {
    return crypto.createHash('sha256').update(secret).digest();
  }
  if (!ephemeralEncKey) {
    ephemeralEncKey = crypto.randomBytes(32);
  }
  return ephemeralEncKey;
}

export function encryptStreamSecret(plain: string): string {
  const key = getStreamEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptStreamSecret(encoded: string | null | undefined): string | null {
  if (!encoded) return null;
  const parts = encoded.split('.');
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = getStreamEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// ── Cloudflare Stream Provider (Server-Side Only) ────────────────────────────
export function getCloudflareStreamStatus() {
  const accountId = (process.env['CLOUDFLARE_ACCOUNT_ID'] || '').trim();
  const apiToken = (process.env['CLOUDFLARE_STREAM_API_TOKEN'] || '').trim();
  const customerSubdomain = (process.env['CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN'] || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const keyId = (process.env['CLOUDFLARE_STREAM_KEY_ID'] || '').trim();
  const jwk = (process.env['CLOUDFLARE_STREAM_JWK'] || '').trim();
  const requireSignedUrls = (process.env['CLOUDFLARE_STREAM_REQUIRE_SIGNED_URLS'] || '').trim().toLowerCase() === 'true';

  const missingEnv: string[] = [];
  if (!accountId) missingEnv.push('CLOUDFLARE_ACCOUNT_ID');
  if (!apiToken) missingEnv.push('CLOUDFLARE_STREAM_API_TOKEN');

  const configured = missingEnv.length === 0;
  return {
    configured,
    signedPlaybackConfigured: Boolean(keyId && jwk),
    requireSignedUrls: Boolean(requireSignedUrls && keyId && jwk),
    customerSubdomain: customerSubdomain || null,
    missingEnv,
    note: configured
      ? 'Cloudflare Stream configured for scalable live broadcasting (viewers consume zero LiveKit participant minutes).'
      : 'Cloudflare Stream is not configured yet. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_STREAM_API_TOKEN in Settings → Secrets to offload live viewers from WebRTC.',
  };
}

export interface CloudflareLiveInputResult {
  configured: boolean;
  uid?: string;
  whipUrl?: string | null;
  whepUrl?: string | null;
  hlsUrl?: string | null;
  rtmpsUrl?: string | null;
  streamKey?: string | null;
  error?: string;
}

export async function createCloudflareLiveInput(params: {
  metaName: string;
  recordingEnabled: boolean;
  requireSignedUrls?: boolean;
}): Promise<CloudflareLiveInputResult> {
  const status = getCloudflareStreamStatus();
  if (!status.configured) {
    return { configured: false, error: status.note };
  }
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_STREAM_API_TOKEN']!.trim();

  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/stream/live_inputs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        meta: { name: params.metaName.slice(0, 120) },
        recording: {
          mode: params.recordingEnabled ? 'automatic' : 'off',
          timeoutSeconds: 60,
          requireSignedURLs: Boolean(params.requireSignedUrls && status.signedPlaybackConfigured),
        },
        preferLowLatency: true,
        deleteRecordingAfterDays: params.recordingEnabled ? 30 : undefined,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: Array<{ message?: string }>;
      result?: {
        uid?: string;
        rtmps?: { url?: string; streamKey?: string };
        rtmpsPlayback?: { url?: string; streamKey?: string };
        webRTC?: { url?: string };
        webRTCPlayback?: { url?: string };
      };
    };

    if (!res.ok || !json.success || !json.result?.uid) {
      const msg = json.errors?.[0]?.message || `Cloudflare Stream HTTP ${res.status}`;
      console.error('Cloudflare live input create failed:', msg);
      return { configured: true, error: `Cloudflare Stream error: ${msg}` };
    }

    const uid = json.result.uid;
    const subdomain = status.customerSubdomain || 'videodelivery.net';
    const hlsUrl = status.customerSubdomain
      ? `https://${subdomain}/${uid}/manifest/video.m3u8`
      : `https://videodelivery.net/${uid}/manifest/video.m3u8`;

    return {
      configured: true,
      uid,
      whipUrl: json.result.webRTC?.url || null,
      whepUrl: json.result.webRTCPlayback?.url || null,
      hlsUrl,
      rtmpsUrl: json.result.rtmps?.url || null,
      streamKey: json.result.rtmps?.streamKey || null,
    };
  } catch (err) {
    console.error('Cloudflare live input request error:', err instanceof Error ? err.message : String(err));
    return { configured: true, error: 'Unable to reach Cloudflare Stream API right now.' };
  }
}

export async function deleteCloudflareLiveInput(uid: string | null | undefined): Promise<void> {
  if (!uid) return;
  const status = getCloudflareStreamStatus();
  if (!status.configured) return;
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_STREAM_API_TOKEN']!.trim();
  try {
    await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/stream/live_inputs/${encodeURIComponent(uid)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${apiToken}` },
        signal: AbortSignal.timeout(8_000),
      },
    );
  } catch (err) {
    console.warn('Cloudflare live input cleanup skipped:', err instanceof Error ? err.message : String(err));
  }
}

export async function getCloudflareLiveInputStatus(uid: string): Promise<{ connected: boolean; status: string } | null> {
  const status = getCloudflareStreamStatus();
  if (!status.configured) return null;
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']!.trim();
  const apiToken = process.env['CLOUDFLARE_STREAM_API_TOKEN']!.trim();
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/stream/live_inputs/${encodeURIComponent(uid)}`,
      {
        headers: { Authorization: `Bearer ${apiToken}` },
        signal: AbortSignal.timeout(6_000),
      },
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as {
      result?: { status?: { current?: { state?: string } } | null };
    };
    const state = json.result?.status?.current?.state || 'disconnected';
    return { connected: state === 'connected', status: state };
  } catch {
    return null;
  }
}

// Create RS256 signed token for Cloudflare Stream playback when signing keys are configured
export function signCloudflarePlaybackToken(videoUid: string, ttlSeconds = 3600): string | null {
  const keyId = (process.env['CLOUDFLARE_STREAM_KEY_ID'] || '').trim();
  const jwkRaw = (process.env['CLOUDFLARE_STREAM_JWK'] || '').trim();
  if (!keyId || !jwkRaw) return null;

  try {
    const jwkJson = jwkRaw.trim().startsWith('{')
      ? JSON.parse(jwkRaw)
      : JSON.parse(Buffer.from(jwkRaw, 'base64').toString('utf8'));
    const privateKey = crypto.createPrivateKey({ key: jwkJson, format: 'jwk' });
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: keyId })).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = Buffer.from(
      JSON.stringify({
        sub: videoUid,
        kid: keyId,
        exp,
        accessRules: [{ type: 'any', action: 'allow' }],
      }),
    ).toString('base64url');
    const signingInput = `${header}.${payload}`;
    const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
    return `${signingInput}.${sig}`;
  } catch (err) {
    console.warn('Cloudflare signed playback URL generation failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export function buildCustomerCloudflareUrls(session: {
  cloudflareLiveInputId: string | null;
  cloudflareHlsUrl: string | null;
  cloudflareWhepUrl: string | null;
}) {
  if (!session.cloudflareLiveInputId) {
    return { hlsUrl: null, whepUrl: null, signed: false };
  }
  const status = getCloudflareStreamStatus();
  const token = status.requireSignedUrls ? signCloudflarePlaybackToken(session.cloudflareLiveInputId, 1800) : null;
  if (token) {
    const subdomain = status.customerSubdomain || 'videodelivery.net';
    return {
      hlsUrl: `https://${subdomain}/${token}/manifest/video.m3u8`,
      whepUrl: session.cloudflareWhepUrl,
      signed: true,
    };
  }
  return {
    hlsUrl: session.cloudflareHlsUrl,
    whepUrl: session.cloudflareWhepUrl,
    signed: false,
  };
}

// ── LiveKit On-Demand Voice Bridge & Egress ──────────────────────────────────
function getLiveKitEnv() {
  const rawUrl = (process.env['LIVEKIT_URL'] || '').trim();
  const apiKey = (process.env['LIVEKIT_API_KEY'] || '').trim();
  const apiSecret = (process.env['LIVEKIT_API_SECRET'] || '').trim();
  const validUrl = rawUrl.startsWith('wss://') || rawUrl.startsWith('ws://') ? rawUrl : '';
  return {
    configured: Boolean(validUrl && apiKey && apiSecret),
    wsUrl: validUrl,
    httpUrl: validUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://'),
    apiKey,
    apiSecret,
  };
}

export function getLiveKitVoiceStatus() {
  const cfg = getLiveKitEnv();
  return {
    configured: cfg.configured,
    url: cfg.configured ? cfg.wsUrl : null,
    missingEnv: cfg.configured ? [] : ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
  };
}

export function getHybridStreamingStatus() {
  const cf = getCloudflareStreamStatus();
  const lk = getLiveKitVoiceStatus();
  const mode = cf.configured && lk.configured
    ? 'HYBRID_CLOUDFLARE'
    : lk.configured
      ? 'LIVEKIT_FALLBACK'
      : 'SIGNALING_ONLY';
  return {
    mode,
    cloudflare: cf,
    livekit: lk,
    note:
      mode === 'HYBRID_CLOUDFLARE'
        ? 'Hybrid mode active: Cloudflare Stream delivers live video to all viewers; LiveKit activates strictly on demand for approved voice speakers.'
        : mode === 'LIVEKIT_FALLBACK'
          ? 'LiveKit SFU active for video & voice. Add Cloudflare Stream credentials to offload viewers and cut WebRTC participant costs.'
          : 'WebSocket chat, voice queue, and product orders are active. Add Cloudflare Stream & LiveKit credentials to enable live video and voice.',
  };
}

// Short-lived (15m), strictly audio-only token for approved guest speakers (video ALWAYS false!)
export async function createLiveKitVoiceToken(params: {
  roomName: string;
  identity: string;
  displayName: string;
  role: 'HOST' | 'VOICE_GUEST';
  marketId: string | null;
  mode: 'PRIVATE' | 'PUBLIC';
  canPublishAudio: boolean;
  isRoomAdmin?: boolean;
}) {
  const cfg = getLiveKitEnv();
  if (!cfg.configured) return null;

  const sources: TrackSource[] = [];
  if (params.canPublishAudio) sources.push(TrackSource.MICROPHONE);
  const canPublish = sources.length > 0;

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: params.identity,
    name: params.displayName,
    ttl: '15m',
    metadata: JSON.stringify({
      role: params.role === 'HOST' ? 'HOST' : 'VOICE_GUEST',
      marketId: params.marketId,
      voiceMode: params.mode,
      audioOnly: params.role !== 'HOST',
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
    url: cfg.wsUrl,
    roomName: params.roomName,
    token,
    identity: params.identity,
    mode: params.mode,
    canPublishAudio: params.canPublishAudio,
    canPublishVideo: false,
  };
}

export async function updateLiveKitVoiceParticipant(params: {
  roomName: string;
  targetIdentity: string;
  canPublishAudio: boolean;
  mode: 'PRIVATE' | 'PUBLIC';
  remove?: boolean;
}): Promise<boolean> {
  const cfg = getLiveKitEnv();
  if (!cfg.configured) return false;
  try {
    const client = new RoomServiceClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
    if (params.remove) {
      await client.removeParticipant(params.roomName, params.targetIdentity);
      return true;
    }
    await client.updateParticipant(params.roomName, params.targetIdentity, {
      metadata: JSON.stringify({
        role: 'VOICE_GUEST',
        voiceMode: params.mode,
        audioOnly: true,
      }),
      permission: {
        canSubscribe: true,
        canPublish: params.canPublishAudio,
        canPublishData: false,
        canPublishSources: params.canPublishAudio ? [TrackSource.MICROPHONE] : [],
      },
    });
    return true;
  } catch (err) {
    console.warn('LiveKit voice participant update skipped:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

// Enforce server-side track subscription isolation so a PRIVATE speaker's audio is NEVER heard by other guests
export async function enforcePrivateVoiceIsolation(params: {
  roomName: string;
  hostIdentity: string;
  privateSpeakerIdentity: string;
}): Promise<void> {
  const cfg = getLiveKitEnv();
  if (!cfg.configured) return;
  try {
    const client = new RoomServiceClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
    const participants = await client.listParticipants(params.roomName);
    const privateP = participants.find((p) => p.identity === params.privateSpeakerIdentity);
    if (!privateP) return;
    const trackSids = (privateP.tracks || [])
      .filter((t) => t.source === TrackSource.MICROPHONE && t.sid)
      .map((t) => t.sid);
    if (trackSids.length === 0) return;

    for (const p of participants) {
      if (p.identity === params.hostIdentity || p.identity === params.privateSpeakerIdentity) continue;
      // Unsubscribe every other guest from the private speaker's microphone track
      await client.updateSubscriptions(params.roomName, p.identity, trackSids, false);
    }
  } catch (err) {
    console.warn('LiveKit private isolation check skipped:', err instanceof Error ? err.message : String(err));
  }
}

// Optional server-side LiveKit Egress → Cloudflare Stream RTMPS audio relay
export async function startLiveKitEgressToCloudflare(params: {
  roomName: string;
  rtmpsUrl: string;
  streamKey: string;
}): Promise<{ egressId: string | null; error?: string }> {
  const cfg = getLiveKitEnv();
  if (!cfg.configured) {
    return { egressId: null, error: 'LiveKit is not configured.' };
  }
  try {
    const egressClient = new EgressClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
    const cleanUrl = params.rtmpsUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanUrl}/${params.streamKey}`;
    const streamOutput = new StreamOutput({
      protocol: StreamProtocol.RTMP,
      urls: [targetUrl],
    });
    const info = await egressClient.startRoomCompositeEgress(
      params.roomName,
      { stream: streamOutput },
      { audioOnly: true },
    );
    return { egressId: info.egressId || null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('LiveKit egress start failed:', msg);
    return { egressId: null, error: msg };
  }
}

export async function stopLiveKitEgress(egressId: string | null | undefined): Promise<void> {
  if (!egressId) return;
  const cfg = getLiveKitEnv();
  if (!cfg.configured) return;
  try {
    const egressClient = new EgressClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
    await egressClient.stopEgress(egressId);
  } catch (err) {
    console.warn('LiveKit egress stop skipped:', err instanceof Error ? err.message : String(err));
  }
}

// ── Premium Trader Live Entitlements (Backend Authoritative) ─────────────────
export interface TraderVoiceEntitlement {
  tier: 'STANDARD' | 'PREMIUM';
  premiumEligible: boolean;
  premiumSuspended: boolean;
  premiumExpiresAt: string | null;
  maxVoiceParticipants: number;
  maxConcurrentSpeakers: number;
  monthlyVoiceMinuteAllowance: number;
  premiumDailyRate: string;
  premiumStreamingHours: number;
  premiumSubscriptionDays: number;
  standardDailyRate: string;
  standardStreamingHours: number;
  effectiveDailyStreamingHours: number;
  customStreamingHoursOverride: number | null;
  voiceIdleGraceSeconds: number;
}

export function getEffectiveTraderStreamingHours(
  trader: Pick<
    typeof traderProfiles.$inferSelect,
    'premiumLiveEnabled' | 'premiumLiveSuspended' | 'premiumLiveExpiresAt' | 'customStreamingHoursOverride'
  > | null | undefined,
  settings: typeof platformSettings.$inferSelect,
  now: Date = new Date(),
): number {
  if (trader?.customStreamingHoursOverride && trader.customStreamingHoursOverride > 0) {
    return Math.min(24, Math.max(1, Math.round(Number(trader.customStreamingHoursOverride))));
  }
  const stdHours = Math.min(24, Math.max(1, Math.round(Number(settings.dailyStreamingHours ?? 4))));
  if (!trader) return stdHours;
  const globalPremiumOn = Boolean(settings.premiumLiveEnabled ?? true);
  const notSuspended = !trader.premiumLiveSuspended;
  const notExpired = !trader.premiumLiveExpiresAt || new Date(trader.premiumLiveExpiresAt).getTime() > now.getTime();
  if (globalPremiumOn && trader.premiumLiveEnabled && notSuspended && notExpired) {
    return Math.min(24, Math.max(1, Math.round(Number(settings.premiumStreamingHours ?? 6))));
  }
  return stdHours;
}

export function computeTraderVoiceEntitlement(
  trader: Pick<
    typeof traderProfiles.$inferSelect,
    'premiumLiveEnabled' | 'premiumLiveSuspended' | 'premiumLiveExpiresAt' | 'premiumVoiceCapacityOverride' | 'customStreamingHoursOverride'
  >,
  settings: typeof platformSettings.$inferSelect,
  now: Date = new Date(),
): TraderVoiceEntitlement {
  const globalPremiumOn = Boolean(settings.premiumLiveEnabled ?? true);
  const notSuspended = !trader.premiumLiveSuspended;
  const notExpired = !trader.premiumLiveExpiresAt || new Date(trader.premiumLiveExpiresAt).getTime() > now.getTime();
  const premiumEligible = Boolean(globalPremiumOn && trader.premiumLiveEnabled && notSuspended && notExpired);

  const stdMax = Math.max(1, Number(settings.standardVoiceMaxParticipants ?? 1));
  const premMax = Math.max(stdMax, Number(trader.premiumVoiceCapacityOverride ?? settings.premiumVoiceMaxParticipants ?? 5));
  const premSpeakers = Math.max(1, Math.min(premMax, Number(settings.premiumMaxConcurrentSpeakers ?? 3)));
  const standardStreamingHours = Math.min(24, Math.max(1, Math.round(Number(settings.dailyStreamingHours ?? 4))));
  const premiumStreamingHours = Math.min(24, Math.max(1, Math.round(Number(settings.premiumStreamingHours ?? 6))));
  const overrideHours =
    trader.customStreamingHoursOverride && trader.customStreamingHoursOverride > 0
      ? Math.min(24, Math.max(1, Math.round(Number(trader.customStreamingHoursOverride))))
      : null;

  return {
    tier: premiumEligible ? 'PREMIUM' : 'STANDARD',
    premiumEligible,
    premiumSuspended: Boolean(trader.premiumLiveSuspended),
    premiumExpiresAt: trader.premiumLiveExpiresAt ? new Date(trader.premiumLiveExpiresAt).toISOString() : null,
    maxVoiceParticipants: premiumEligible ? premMax : stdMax,
    maxConcurrentSpeakers: premiumEligible ? premSpeakers : 1,
    monthlyVoiceMinuteAllowance: premiumEligible
      ? Math.max(30, Number(settings.premiumVoiceMonthlyMinutes ?? 600))
      : Math.max(15, Number(settings.standardVoiceMonthlyMinutes ?? 120)),
    premiumDailyRate: Number(settings.premiumTraderDailyRate ?? '15.00').toFixed(2),
    premiumStreamingHours,
    premiumSubscriptionDays: Math.max(1, Number(settings.premiumSubscriptionDays ?? 30)),
    standardDailyRate: Number(settings.traderDailyRate ?? '5.00').toFixed(2),
    standardStreamingHours,
    effectiveDailyStreamingHours: overrideHours ?? (premiumEligible ? premiumStreamingHours : standardStreamingHours),
    customStreamingHoursOverride: overrideHours,
    voiceIdleGraceSeconds: Math.max(30, Number(settings.voiceIdleGraceSeconds ?? 90)),
  };
}

// ── Waiting Queue Helper ─────────────────────────────────────────────────────
export async function recomputeVoiceQueue(sessionId: string) {
  const waiting = await db
    .select()
    .from(voiceRequests)
    .where(and(eq(voiceRequests.sessionId, sessionId), eq(voiceRequests.status, 'WAITING')))
    .orderBy(asc(voiceRequests.createdAt));

  for (let i = 0; i < waiting.length; i++) {
    const expectedPos = i + 1;
    if (waiting[i].queuePosition !== expectedPos) {
      await db
        .update(voiceRequests)
        .set({ queuePosition: expectedPos, updatedAt: new Date() })
        .where(eq(voiceRequests.id, waiting[i].id));
      waiting[i] = { ...waiting[i], queuePosition: expectedPos };
    }
  }
  return waiting;
}

// ── Voice & Streaming Cost Rollup (Configurable Rates, Never Hardcoded) ──────
export function getMonthKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export async function accumulateVoiceUsage(params: {
  traderId: string;
  privateSeconds: number;
  publicSeconds: number;
  incrementSessionCount: boolean;
  settings: typeof platformSettings.$inferSelect;
  at?: Date;
}): Promise<void> {
  const monthKey = getMonthKey(params.at || new Date());
  const privMin = Math.max(0, params.privateSeconds) / 60;
  const pubMin = Math.max(0, params.publicSeconds) / 60;
  const totalMin = privMin + pubMin;

  // LiveKit participant-minutes estimate: host + guest (2x) during voice session
  const lkRate = Number(params.settings.livekitRatePerParticipantMinUsd ?? '0.004');
  const estLkUsd = totalMin * 2 * (Number.isFinite(lkRate) && lkRate >= 0 ? lkRate : 0.004);
  const sessInc = params.incrementSessionCount ? 1 : 0;

  await db
    .insert(voiceUsageRecords)
    .values({
      traderId: params.traderId,
      monthKey,
      privateMinutes: privMin.toFixed(2),
      publicMinutes: pubMin.toFixed(2),
      totalMinutes: totalMin.toFixed(2),
      sessionCount: sessInc,
      estimatedLivekitUsd: estLkUsd.toFixed(4),
      estimatedCloudflareUsd: '0.0000',
    })
    .onConflictDoUpdate({
      target: [voiceUsageRecords.traderId, voiceUsageRecords.monthKey],
      set: {
        privateMinutes: sql`${voiceUsageRecords.privateMinutes} + ${privMin.toFixed(2)}::numeric`,
        publicMinutes: sql`${voiceUsageRecords.publicMinutes} + ${pubMin.toFixed(2)}::numeric`,
        totalMinutes: sql`${voiceUsageRecords.totalMinutes} + ${totalMin.toFixed(2)}::numeric`,
        sessionCount: sql`${voiceUsageRecords.sessionCount} + ${sessInc}`,
        estimatedLivekitUsd: sql`${voiceUsageRecords.estimatedLivekitUsd} + ${estLkUsd.toFixed(4)}::numeric`,
        updatedAt: new Date(),
      },
    });
}

export async function finalizeVoiceSessionRecord(params: {
  voiceSession: typeof voiceSessions.$inferSelect;
  reason: 'TRADER_ENDED' | 'TRADER_NEXT' | 'CUSTOMER_LEFT' | 'IDLE_TIMEOUT' | 'BROADCAST_ENDED' | 'ERROR';
  settings: typeof platformSettings.$inferSelect;
}): Promise<typeof voiceSessions.$inferSelect> {
  const now = new Date();
  const elapsedSinceSwitch = Math.max(
    0,
    Math.round((now.getTime() - new Date(params.voiceSession.lastModeSwitchAt).getTime()) / 1000),
  );
  const addPriv = params.voiceSession.mode === 'PRIVATE' ? elapsedSinceSwitch : 0;
  const addPub = params.voiceSession.mode === 'PUBLIC' ? elapsedSinceSwitch : 0;
  const finalPriv = params.voiceSession.privateSeconds + addPriv;
  const finalPub = params.voiceSession.publicSeconds + addPub;
  const finalTotal = finalPriv + finalPub;

  const [updated] = await db
    .update(voiceSessions)
    .set({
      status: 'ENDED',
      isMuted: true,
      privateSeconds: finalPriv,
      publicSeconds: finalPub,
      totalSeconds: finalTotal,
      endedReason: params.reason,
      endedAt: now,
    })
    .where(eq(voiceSessions.id, params.voiceSession.id))
    .returning();

  if (params.voiceSession.requestId) {
    await db
      .update(voiceRequests)
      .set({ status: 'ENDED', endedAt: now, updatedAt: now })
      .where(eq(voiceRequests.id, params.voiceSession.requestId));
  }

  await accumulateVoiceUsage({
    traderId: params.voiceSession.traderId,
    privateSeconds: finalPriv,
    publicSeconds: finalPub,
    incrementSessionCount: true,
    settings: params.settings,
    at: now,
  });

  // Always disconnect unused voice participant immediately to keep costs near zero
  const [liveSession] = await db
    .select({ roomName: liveSessions.roomName })
    .from(liveSessions)
    .where(eq(liveSessions.id, params.voiceSession.sessionId))
    .limit(1);
  if (liveSession) {
    await updateLiveKitVoiceParticipant({
      roomName: liveSession.roomName,
      targetIdentity: params.voiceSession.customerUserId,
      canPublishAudio: false,
      mode: params.voiceSession.mode === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
      remove: true,
    });
  }

  return updated;
}

export async function recordBroadcastCostSnapshot(params: {
  traderId: string;
  broadcastSeconds: number;
  estimatedViewerMinutes: number;
  settings: typeof platformSettings.$inferSelect;
}) {
  const monthKey = getMonthKey();
  const bMin = Math.max(0, params.broadcastSeconds) / 60;
  const dMin = Math.max(0, params.estimatedViewerMinutes);
  const cfDeliveryRate = Number(params.settings.cloudflareStreamRatePer1kMinUsd ?? '1.00');
  const cfStorageRate = Number(params.settings.cloudflareStorageRatePer1kMinUsd ?? '5.00');
  const estCfUsd = (dMin / 1000) * cfDeliveryRate + (bMin / 1000) * cfStorageRate * 0.25;

  await db
    .insert(voiceUsageRecords)
    .values({
      traderId: params.traderId,
      monthKey,
      privateMinutes: '0.00',
      publicMinutes: '0.00',
      totalMinutes: '0.00',
      sessionCount: 0,
      cloudflareBroadcastMinutes: bMin.toFixed(2),
      cloudflareDeliveryMinutes: dMin.toFixed(2),
      estimatedLivekitUsd: '0.0000',
      estimatedCloudflareUsd: estCfUsd.toFixed(4),
    })
    .onConflictDoUpdate({
      target: [voiceUsageRecords.traderId, voiceUsageRecords.monthKey],
      set: {
        cloudflareBroadcastMinutes: sql`${voiceUsageRecords.cloudflareBroadcastMinutes} + ${bMin.toFixed(2)}::numeric`,
        cloudflareDeliveryMinutes: sql`${voiceUsageRecords.cloudflareDeliveryMinutes} + ${dMin.toFixed(2)}::numeric`,
        estimatedCloudflareUsd: sql`${voiceUsageRecords.estimatedCloudflareUsd} + ${estCfUsd.toFixed(4)}::numeric`,
        updatedAt: new Date(),
      },
    });
}
