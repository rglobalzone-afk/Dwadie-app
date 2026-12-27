import React, { useEffect, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Shield,
  Users,
  SkipForward,
  MessageSquareHeart,
  Crown,
  XCircle,
  Clock,
  Check,
  AlertTriangle,
} from 'lucide-react';
import type {
  VoiceRequestRecord,
  VoiceSessionRecord,
  TraderVoiceEntitlement,
} from '../types';

interface TraderVoiceControlPanelProps {
  streamTier: string;
  voiceMaxParticipants: number;
  entitlement: TraderVoiceEntitlement | null;
  voiceRequests: VoiceRequestRecord[];
  activeVoiceSessions: VoiceSessionRecord[];
  monthlyVoiceMinutesUsed: number;
  politeReminderText?: string;
  busy?: boolean;
  onDecideRequest: (
    requestId: string,
    action: 'APPROVE_PRIVATE' | 'APPROVE_PUBLIC' | 'DECLINE' | 'KEEP_WAITING',
  ) => Promise<void>;
  onToggleMic: (voiceSessionId: string, nextMuted: boolean) => Promise<void>;
  onSwitchMode: (
    voiceSessionId: string,
    nextMode: 'PRIVATE' | 'PUBLIC',
    traderConfirmedPublic?: boolean,
  ) => Promise<void>;
  onSendReminder: (voiceSessionId: string) => Promise<void>;
  onEndSession: (voiceSessionId: string) => Promise<void>;
  onEndAllSessions: () => Promise<void>;
  onNextCustomer: (endVoiceSessionId?: string, mode?: 'PRIVATE' | 'PUBLIC') => Promise<void>;
  onUpdateCapacity: (nextMax: number) => Promise<void>;
}

function formatDuration(startedAt: string, tick: number): string {
  void tick;
  const sec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TraderVoiceControlPanel: React.FC<TraderVoiceControlPanelProps> = ({
  streamTier,
  voiceMaxParticipants,
  entitlement,
  voiceRequests,
  activeVoiceSessions,
  monthlyVoiceMinutesUsed,
  busy = false,
  onDecideRequest,
  onToggleMic,
  onSwitchMode,
  onSendReminder,
  onEndSession,
  onEndAllSessions,
  onNextCustomer,
  onUpdateCapacity,
}) => {
  const [tick, setTick] = useState(0);
  const [confirmPublicTarget, setConfirmPublicTarget] = useState<VoiceSessionRecord | null>(null);

  useEffect(() => {
    if (activeVoiceSessions.length === 0) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [activeVoiceSessions.length]);

  const isPremium = streamTier === 'PREMIUM' && Boolean(entitlement?.premiumEligible);
  const maxCap = isPremium ? (entitlement?.maxVoiceParticipants ?? 5) : 1;
  const allowance = entitlement?.monthlyVoiceMinuteAllowance ?? 120;
  const usagePct = Math.min(100, Math.round((monthlyVoiceMinutesUsed / Math.max(1, allowance)) * 100));

  return (
    <div className="space-y-3 rounded-2xl border border-[#1a6e43]/60 bg-[#052e1b] p-3 text-white shadow-xl">
      {/* Header + Tier / Capacity */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#165c37]/60 pb-2.5">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#facc15]" />
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-100">
            Voice Control &amp; Queue
          </h3>
          {isPremium && (
            <span className="inline-flex items-center gap-1 rounded bg-[#facc15] px-1.5 py-0.5 text-[10px] font-extrabold text-[#052917]">
              <Crown className="h-3 w-3" /> Premium
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-emerald-200/80">
            Guests: <strong className="text-white">{activeVoiceSessions.length}/{voiceMaxParticipants}</strong>
          </span>
          {isPremium && maxCap > 1 && (
            <select
              value={voiceMaxParticipants}
              onChange={(e) => onUpdateCapacity(Number(e.target.value))}
              aria-label="Maximum voice participants"
              className="rounded border border-[#1f7547] bg-[#042314] px-1.5 py-0.5 text-[11px] font-bold text-[#facc15] focus:outline-none"
            >
              {Array.from({ length: maxCap }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  Cap {n}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Confirm Private -> Public modal inline card */}
      {confirmPublicTarget && (
        <div className="rounded-xl border border-[#facc15]/70 bg-[#3a2f05]/90 p-3 text-xs">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#facc15]" />
            <div className="space-y-2">
              <p className="font-bold text-[#fef08a]">
                Switch {confirmPublicTarget.customerName} to PUBLIC VOICE?
              </p>
              <p className="text-[11px] text-amber-100/90">
                Every viewer watching this livestream will immediately hear {confirmPublicTarget.customerName}&rsquo;s voice. Only confirm when ready.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const target = confirmPublicTarget;
                    setConfirmPublicTarget(null);
                    await onSwitchMode(target.id, 'PUBLIC', true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#facc15] px-3 py-1 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
                >
                  <Check className="h-3.5 w-3.5" /> Confirm Public
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPublicTarget(null)}
                  className="rounded-lg bg-white/10 px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                >
                  Keep Private
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Approved Speakers */}
      {activeVoiceSessions.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-300">
              Active Speakers ({activeVoiceSessions.length})
            </span>
            {activeVoiceSessions.length > 1 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onEndAllSessions()}
                className="text-[11px] font-bold text-red-300 hover:text-red-200"
              >
                End All
              </button>
            )}
          </div>

          {activeVoiceSessions.map((vs) => {
            const isPublic = vs.mode === 'PUBLIC';
            return (
              <div
                key={vs.id}
                className={`rounded-xl border p-2.5 ${
                  isPublic
                    ? 'border-[#facc15]/60 bg-[#232005]/80'
                    : 'border-emerald-500/40 bg-[#063821]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-white">{vs.customerName}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-emerald-200/85">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3 text-[#facc15]" />
                        {formatDuration(vs.startedAt, tick)}
                      </span>
                      {vs.status === 'RECONNECTING' && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                          Reconnecting…
                        </span>
                      )}
                      <span>{vs.isMuted ? 'Mic Muted' : 'Mic Live'}</span>
                    </div>
                  </div>

                  {/* Live Privacy Switch: PRIVATE <-> PUBLIC */}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (isPublic) {
                        void onSwitchMode(vs.id, 'PRIVATE');
                      } else {
                        setConfirmPublicTarget(vs);
                      }
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide transition ${
                      isPublic
                        ? 'bg-[#facc15] text-[#052917] hover:bg-yellow-300'
                        : 'bg-emerald-700 text-white hover:bg-emerald-600'
                    }`}
                    title={isPublic ? 'Switch back to Private Voice' : 'Switch to Public Voice (All viewers hear)'}
                  >
                    {isPublic ? (
                      <>
                        <Radio className="h-3 w-3" /> Public Voice
                      </>
                    ) : (
                      <>
                        <Shield className="h-3 w-3" /> Private Voice
                      </>
                    )}
                  </button>
                </div>

                {/* Trader action buttons: NO auto-disconnect, trader controls everything */}
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleMic(vs.id, !vs.isMuted)}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                      vs.isMuted
                        ? 'bg-[#16a34a] text-white hover:bg-[#15803d]'
                        : 'bg-amber-500 text-[#052917] hover:bg-amber-400'
                    }`}
                  >
                    {vs.isMuted ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                    {vs.isMuted ? 'Unmute' : 'Mute'}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSendReminder(vs.id)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-white/5 px-2 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-white/10"
                    title="Send polite reminder to keep conversation brief"
                  >
                    <MessageSquareHeart className="h-3.5 w-3.5 text-[#facc15]" />
                    Remind{vs.reminderCount > 0 ? ` (${vs.reminderCount})` : ''}
                  </button>

                  <button
                    type="button"
                    disabled={busy || voiceRequests.length === 0}
                    onClick={() => onNextCustomer(vs.id, vs.mode)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-white/5 px-2 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-white/10 disabled:opacity-40"
                  >
                    <SkipForward className="h-3.5 w-3.5" /> Next
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEndSession(vs.id)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#ef4444] px-2 py-1.5 text-[11px] font-bold text-white hover:bg-red-600"
                  >
                    <PhoneOff className="h-3.5 w-3.5" /> End
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[#1e6a42] bg-[#042415] px-3 py-2.5 text-center text-[11px] text-emerald-200/80">
          No active guest speakers. Live voice stays idle to keep streaming costs minimal.
        </div>
      )}

      {/* Waiting Queue */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold uppercase tracking-wide text-emerald-300">
            Waiting Queue ({voiceRequests.length})
          </span>
          {activeVoiceSessions.length < voiceMaxParticipants && voiceRequests.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onNextCustomer(undefined, 'PRIVATE')}
              className="font-bold text-[#facc15] hover:underline"
            >
              Approve Next (#1)
            </button>
          )}
        </div>

        {voiceRequests.length === 0 ? (
          <p className="text-[11px] text-emerald-200/60">No customers currently waiting to speak.</p>
        ) : (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
            {voiceRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-1.5 rounded-xl border border-[#1a5f3b] bg-[#042516] p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-white">
                      <span className="mr-1.5 text-[#facc15]">#{req.queuePosition}</span>
                      {req.displayName}
                    </p>
                    <p className="truncate text-[10px] text-emerald-200/75">
                      Prefers {req.requestedMode}
                      {req.topic ? ` · "${req.topic}"` : ''}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecideRequest(req.id, 'APPROVE_PRIVATE')}
                    className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-500"
                  >
                    <Shield className="h-3 w-3" /> Private
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecideRequest(req.id, 'APPROVE_PUBLIC')}
                    className="inline-flex items-center justify-center gap-1 rounded-md bg-[#facc15] px-2 py-1 text-[10px] font-extrabold text-[#052917] hover:bg-yellow-300"
                  >
                    <Radio className="h-3 w-3" /> Public
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecideRequest(req.id, 'DECLINE')}
                    className="inline-flex items-center justify-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[10px] font-semibold text-red-200 hover:bg-red-500/30"
                  >
                    <XCircle className="h-3 w-3" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Monthly Voice Usage Meter */}
      <div className="rounded-xl bg-[#042314] px-3 py-2">
        <div className="flex items-center justify-between text-[10px] text-emerald-200/90">
          <span>Monthly Voice Usage</span>
          <span className="font-bold text-white">
            {monthlyVoiceMinutesUsed.toFixed(1)} / {allowance} min ({usagePct}%)
          </span>
        </div>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0b3e26]">
          <div
            className={`h-full rounded-full transition-all ${
              usagePct >= 90 ? 'bg-[#ef4444]' : usagePct >= 70 ? 'bg-[#facc15]' : 'bg-[#10b981]'
            }`}
            style={{ width: `${usagePct}%` }}
          />
        </div>
      </div>
    </div>
  );
};
