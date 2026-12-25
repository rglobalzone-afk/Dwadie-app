import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  Store,
  Users,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';

export type AnnouncementAudience = 'TRADERS' | 'CUSTOMERS' | 'ALL';

interface AnnouncementItem {
  id: string;
  audience: AnnouncementAudience;
  title: string;
  message: string;
  recipientCount: number;
  sentByEmail: string;
  createdAt: string;
}

interface SectionConfig {
  audience: AnnouncementAudience;
  sectionNumber: string;
  heading: string;
  subtitle: string;
  buttonLabel: string;
  placeholderTitle: string;
  placeholderMessage: string;
  emptyText: string;
  icon: React.ComponentType<{ className?: string }>;
  accentBorder: string;
  accentHeaderBg: string;
  accentBadge: string;
  accentButton: string;
  accentIcon: string;
}

const SECTIONS: SectionConfig[] = [
  {
    audience: 'TRADERS',
    sectionNumber: 'Section 1',
    heading: 'Announcement to Traders Only',
    subtitle: 'Delivered straight to every active trader’s notification box with a red unread indicator.',
    buttonLabel: 'Send to All Traders',
    placeholderTitle: 'e.g. Updated Market Day Hours',
    placeholderMessage: 'Write an announcement exclusively for Dwadie traders...',
    emptyText: 'No trader-only announcements sent yet.',
    icon: Store,
    accentBorder: 'border-amber-500/30',
    accentHeaderBg: 'bg-amber-500/10 border-b border-amber-500/20',
    accentBadge: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
    accentButton: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
    accentIcon: 'text-amber-300',
  },
  {
    audience: 'CUSTOMERS',
    sectionNumber: 'Section 2',
    heading: 'Announcement to Customers Only',
    subtitle: 'Delivered straight to every active customer’s notification box with a red unread indicator.',
    buttonLabel: 'Send to All Customers',
    placeholderTitle: 'e.g. New Weekend Delivery Slots',
    placeholderMessage: 'Write an announcement exclusively for Dwadie customers...',
    emptyText: 'No customer-only announcements sent yet.',
    icon: Users,
    accentBorder: 'border-emerald-500/30',
    accentHeaderBg: 'bg-emerald-500/10 border-b border-emerald-500/20',
    accentBadge: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30',
    accentButton: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    accentIcon: 'text-emerald-300',
  },
  {
    audience: 'ALL',
    sectionNumber: 'Section 3',
    heading: 'Announcement to the Entire App',
    subtitle: 'Broadcasts simultaneously to both customers and traders across Dwadie with a red unread indicator.',
    buttonLabel: 'Send to Entire App',
    placeholderTitle: 'e.g. Scheduled Maintenance Notice',
    placeholderMessage: 'Write a platform-wide announcement for both traders and customers...',
    emptyText: 'No app-wide announcements sent yet.',
    icon: Globe,
    accentBorder: 'border-violet-500/35',
    accentHeaderBg: 'bg-violet-500/10 border-b border-violet-500/20',
    accentBadge: 'bg-violet-500/20 text-violet-300 border border-violet-500/30',
    accentButton: 'bg-violet-600 hover:bg-violet-500 text-white',
    accentIcon: 'text-violet-300',
  },
];

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminAnnouncementsPanel() {
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [drafts, setDrafts] = useState<Record<AnnouncementAudience, { title: string; message: string }>>({
    TRADERS: { title: '', message: '' },
    CUSTOMERS: { title: '', message: '' },
    ALL: { title: '', message: '' },
  });
  const [sending, setSending] = useState<Record<AnnouncementAudience, boolean>>({
    TRADERS: false,
    CUSTOMERS: false,
    ALL: false,
  });
  const [feedback, setFeedback] = useState<
    Record<AnnouncementAudience, { type: 'ok' | 'err'; text: string } | null>
  >({
    TRADERS: null,
    CUSTOMERS: null,
    ALL: null,
  });

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch('/api/admin/announcements');
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setLoadError(body.error || `Could not load announcements (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as { announcements?: AnnouncementItem[] };
      setAnnouncements(data.announcements || []);
    } catch {
      setLoadError('Network error while loading announcements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const handleSend = async (audience: AnnouncementAudience, e: React.FormEvent) => {
    e.preventDefault();
    const draft = drafts[audience];
    const title = draft.title.trim();
    const message = draft.message.trim();

    if (title.length < 2 || message.length < 3) {
      setFeedback((prev) => ({
        ...prev,
        [audience]: { type: 'err', text: 'Please enter both a headline and an announcement message.' },
      }));
      return;
    }

    setSending((prev) => ({ ...prev, [audience]: true }));
    setFeedback((prev) => ({ ...prev, [audience]: null }));
    try {
      const res = await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({ audience, title, message }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        recipientCount?: number;
        announcement?: AnnouncementItem;
      };
      if (!res.ok) {
        setFeedback((prev) => ({
          ...prev,
          [audience]: { type: 'err', text: data.error || `Failed to send announcement (HTTP ${res.status}).` },
        }));
        return;
      }

      if (data.announcement) {
        setAnnouncements((prev) => [data.announcement!, ...prev]);
      }
      setDrafts((prev) => ({ ...prev, [audience]: { title: '', message: '' } }));
      const count = data.recipientCount ?? 0;
      const targetWord =
        audience === 'TRADERS'
          ? count === 1 ? 'trader' : 'traders'
          : audience === 'CUSTOMERS'
            ? count === 1 ? 'customer' : 'customers'
            : count === 1 ? 'user' : 'users';
      setFeedback((prev) => ({
        ...prev,
        [audience]: {
          type: 'ok',
          text: `Sent to ${count} active ${targetWord}. Their notification box now shows a red unread indicator until opened and read.`,
        },
      }));
    } catch {
      setFeedback((prev) => ({
        ...prev,
        [audience]: { type: 'err', text: 'Network error while sending announcement.' },
      }));
    } finally {
      setSending((prev) => ({ ...prev, [audience]: false }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600/20 text-violet-300 border border-violet-500/30">
            <Megaphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Head Admin Announcements</h2>
            <p className="mt-1 text-xs text-slate-400">
              Send targeted announcements in three sections. Each announcement lands in recipients’ notification box with a red unread indicator that disappears as soon as they open and read it.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAnnouncements()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh History
        </button>
      </div>

      {loadError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6">
        {SECTIONS.map((cfg) => {
          const Icon = cfg.icon;
          const draft = drafts[cfg.audience];
          const isSending = sending[cfg.audience];
          const status = feedback[cfg.audience];
          const history = announcements.filter((item) => item.audience === cfg.audience);

          return (
            <section
              key={cfg.audience}
              className={`overflow-hidden rounded-2xl border bg-[#111827] ${cfg.accentBorder}`}
            >
              <div className={`px-5 py-4 flex flex-wrap items-center justify-between gap-3 ${cfg.accentHeaderBg}`}>
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-950/60 border border-slate-800">
                    <Icon className={`h-4 w-4 ${cfg.accentIcon}`} />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${cfg.accentBadge}`}>
                        {cfg.sectionNumber}
                      </span>
                      <h3 className="font-display text-base font-bold text-white">{cfg.heading}</h3>
                    </div>
                    <p className="mt-1 text-xs text-slate-300/90">{cfg.subtitle}</p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-slate-300 tabular-nums">
                  {history.length} sent
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
                {/* Composer */}
                <form
                  onSubmit={(e) => void handleSend(cfg.audience, e)}
                  className="lg:col-span-6 p-5 space-y-4"
                >
                  <div>
                    <label
                      htmlFor={`ann-title-${cfg.audience}`}
                      className="block text-xs font-semibold text-slate-300 mb-1.5"
                    >
                      Announcement Title
                    </label>
                    <input
                      id={`ann-title-${cfg.audience}`}
                      type="text"
                      maxLength={120}
                      value={draft.title}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [cfg.audience]: { ...prev[cfg.audience], title: e.target.value },
                        }))
                      }
                      placeholder={cfg.placeholderTitle}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`ann-msg-${cfg.audience}`}
                      className="block text-xs font-semibold text-slate-300 mb-1.5"
                    >
                      Message
                    </label>
                    <textarea
                      id={`ann-msg-${cfg.audience}`}
                      rows={4}
                      maxLength={1500}
                      value={draft.message}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [cfg.audience]: { ...prev[cfg.audience], message: e.target.value },
                        }))
                      }
                      placeholder={cfg.placeholderMessage}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 resize-y"
                    />
                    <p className="mt-1 text-right text-[11px] text-slate-500 tabular-nums">
                      {draft.message.length}/1500
                    </p>
                  </div>

                  {status && (
                    <div
                      className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs ${
                        status.type === 'ok'
                          ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                          : 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      {status.type === 'ok' ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      )}
                      <span>{status.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSending}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors disabled:opacity-60 ${cfg.accentButton}`}
                  >
                    {isSending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        {cfg.buttonLabel}
                      </>
                    )}
                  </button>
                </form>

                {/* Sent History */}
                <div className="lg:col-span-6 p-5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-3">
                    Recently Sent
                  </h4>
                  {loading ? (
                    <div className="flex items-center gap-2 py-8 text-xs text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading history...
                    </div>
                  ) : history.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-500">
                      {cfg.emptyText}
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                      {history.map((item) => (
                        <article
                          key={item.id}
                          className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h5 className="text-sm font-semibold text-white">{item.title}</h5>
                            <span className="text-[11px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
                              {item.recipientCount} sent
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                            {item.message}
                          </p>
                          <p className="mt-2 text-[11px] text-slate-500">
                            {formatDateTime(item.createdAt)} · {item.sentByEmail}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
