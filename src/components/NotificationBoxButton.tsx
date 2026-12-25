import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, ChevronRight, Loader2, Megaphone, X } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  channel: string;
  linkPath: string | null;
  read: boolean;
  createdAt: string;
}

interface NotificationBoxButtonProps {
  variant?: 'light' | 'subtle' | 'header';
  className?: string;
}

function getAnnouncementLabel(channel: string): string | null {
  if (channel === 'ANNOUNCEMENT_TRADERS') return 'Traders Announcement';
  if (channel === 'ANNOUNCEMENT_CUSTOMERS') return 'Customers Announcement';
  if (channel === 'ANNOUNCEMENT_ALL') return 'App-Wide Announcement';
  return null;
}

function formatTime(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSafeInternalPath(path: string | null | undefined): path is string {
  if (!path || typeof path !== 'string') return false;
  return path.startsWith('/') && !path.startsWith('//');
}

export function NotificationBoxButton({ variant = 'light', className = '' }: NotificationBoxButtonProps) {
  const { user, setAuthUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(user?.unreadNotifications ?? 0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const userRef = useRef(user);
  userRef.current = user;

  // Keep local unreadCount synchronized if auth profile refreshes
  useEffect(() => {
    if (typeof user?.unreadNotifications === 'number') {
      setUnreadCount(user.unreadNotifications);
    }
  }, [user?.unreadNotifications, user?.userId]);

  const syncAuthUnread = useCallback(
    (nextCount: number) => {
      setUnreadCount(nextCount);
      const current = userRef.current;
      if (current && current.unreadNotifications !== nextCount) {
        setAuthUser({ ...current, unreadNotifications: nextCount });
      }
    },
    [setAuthUser],
  );

  const loadNotifications = useCallback(
    async (silent = false) => {
      if (!userRef.current) return;
      if (!silent) setLoading(true);
      setError('');
      try {
        const res = await apiFetch('/api/notifications');
        if (!res.ok) {
          if (!silent) setError('Could not load notifications.');
          return;
        }
        const data = (await res.json()) as {
          notifications?: NotificationItem[];
          unreadCount?: number;
        };
        const rows = data.notifications || [];
        setItems(rows);
        const computedUnread =
          typeof data.unreadCount === 'number'
            ? data.unreadCount
            : rows.filter((r) => !r.read).length;
        syncAuthUnread(computedUnread);
      } catch {
        if (!silent) setError('Network error while loading notifications.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [syncAuthUnread],
  );

  // Check for new announcements periodically and on mount
  useEffect(() => {
    if (!user?.userId) return;
    void loadNotifications(true);
    const timer = window.setInterval(() => {
      void loadNotifications(true);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [user?.userId, loadNotifications]);

  // Close on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void loadNotifications(false);
    }
  };

  const handleOpenItem = async (item: NotificationItem) => {
    setExpandedId((prev) => (prev === item.id ? null : item.id));
    if (item.read) return;

    // Immediately clear the red unread indicator for responsive UX
    const nextItems = items.map((n) => (n.id === item.id ? { ...n, read: true } : n));
    setItems(nextItems);
    syncAuthUnread(Math.max(0, nextItems.filter((n) => !n.read).length));

    try {
      const res = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { unreadCount?: number };
        if (typeof data.unreadCount === 'number') {
          syncAuthUnread(data.unreadCount);
        }
      } else {
        // Reload authoritative state if request failed
        void loadNotifications(true);
      }
    } catch {
      void loadNotifications(true);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    const nextItems = items.map((n) => ({ ...n, read: true }));
    setItems(nextItems);
    syncAuthUnread(0);
    try {
      const res = await apiFetch('/api/notifications/read-all', { method: 'POST' });
      if (!res.ok) {
        void loadNotifications(true);
      }
    } catch {
      void loadNotifications(true);
    } finally {
      setMarkingAll(false);
    }
  };

  const buttonClasses =
    variant === 'subtle'
      ? 'relative inline-flex items-center justify-center rounded-xl bg-[#eef3fb] p-2 text-[#07193f] hover:bg-slate-200/70 transition-colors'
      : variant === 'header'
        ? 'relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-[#07193f] hover:bg-slate-50 transition-colors'
        : 'relative inline-flex items-center justify-center rounded-full border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 transition-colors';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'Notifications'}
        className={buttonClasses}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification Box"
          className="fixed right-3 left-3 top-16 z-50 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-[#07193f] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#f5c418]" />
              <h3 className="text-sm font-bold">Notifications</h3>
              {unreadCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={markingAll}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-60"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[65vh] sm:max-h-[420px] overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#07193f]" />
                Loading notifications...
              </div>
            ) : error ? (
              <div className="px-4 py-8 text-center text-xs text-rose-600">{error}</div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-600">No notifications yet</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Announcements from Head Admin will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const announcementLabel = getAnnouncementLabel(item.channel);
                const isExpanded = expandedId === item.id;
                const safeLink = isSafeInternalPath(item.linkPath) ? item.linkPath : null;

                return (
                  <div
                    key={item.id}
                    className={`transition-colors ${!item.read ? 'bg-red-50/50' : 'bg-white'}`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenItem(item)}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="mt-1.5 w-2.5 shrink-0 flex justify-center">
                          {!item.read && (
                            <span
                              className="h-2.5 w-2.5 rounded-full bg-red-600"
                              aria-label="Unread"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          {announcementLabel && (
                            <div className="mb-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#07193f]">
                              <Megaphone className="h-3 w-3 text-amber-600" />
                              {announcementLabel}
                            </div>
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs leading-snug ${
                                !item.read ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                              }`}
                            >
                              {item.title}
                            </p>
                            {!item.read && (
                              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-red-600">
                                New
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-1 text-xs text-slate-600 leading-relaxed whitespace-pre-wrap ${
                              isExpanded ? '' : 'line-clamp-2'
                            }`}
                          >
                            {item.message}
                          </p>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-400">
                              {formatTime(item.createdAt)}
                            </span>
                            <span className="text-[11px] font-semibold text-[#07193f]">
                              {isExpanded ? 'Hide' : !item.read ? 'Open & read' : 'Read'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </button>

                    {isExpanded && safeLink && (
                      <div className="px-4 pb-3 pl-9">
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            navigate(safeLink);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#07193f] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#102a63]"
                        >
                          Open Page
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
