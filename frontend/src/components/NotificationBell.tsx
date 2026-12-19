import { useNavigate } from 'react-router-dom';
import React, { useState, useEffect, useRef } from 'react';
import { Bell, CheckCheck, Sparkles, Trash2, X, ExternalLink, Volume2, VolumeX, Music } from 'lucide-react';
import { api, AppNotification, isNotificationForUser } from '../lib/api';
import { useAuthRole } from '../hooks/useAuthRole';
import { playDongSound, isSoundEnabled, setSoundEnabled } from '../lib/sound';

export function NotificationBell() {
  const navigate = useNavigate();
  const { role, userId, isLoaded } = useAuthRole();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [live, setLive] = useState(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [latestToast, setLatestToast] = useState<AppNotification | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) {
      playDongSound();
    }
  };

  // Map internal role names
  const effectiveRole = role;

  useEffect(() => {
    if (!userId) return;
    let seen: Set<string> | undefined;
    let toastTimer: ReturnType<typeof setTimeout>;
    const unsubscribe = api.watch(({ notifications: items, unread_count }) => {
      const fresh =
        seen &&
        items.find((n) => !n.is_read && !seen!.has(n.id) && isNotificationForUser(n, userId, effectiveRole));
      seen = new Set([...(seen || []), ...items.map((n) => n.id)].slice(-500));
      setNotifications(items);
      setUnreadCount(unread_count);
      if (fresh) {
        playDongSound();
        setLatestToast(fresh);
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => setLatestToast(null), 5000);
      }
    }, setLive);

    // Close dropdown on click outside
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      unsubscribe();
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [effectiveRole, userId, isLoaded]);

  // Close dropdown on Escape key and return focus to bell trigger
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        bellButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const handleMarkRead = async (id: string) => {
    setActionError(null);
    try {
      await api.markNotificationRead(id, userId, effectiveRole);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Unable to mark notification as read.');
      return;
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    if (notifications.some((n) => n.id === id && !n.is_read)) setUnreadCount((c) => Math.max(0, c - 1));
  };

  const handleMarkAllRead = async () => {
    setActionError(null);
    try {
      await api.markAllNotificationsRead(effectiveRole, userId);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Unable to mark all notifications as read.');
      return;
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
  };

  const formatTimeAgo = (isoString: string) => {
    try {
      const diffMs = Date.now() - new Date(isoString).getTime();
      const diffMins = Math.floor(diffMs / (60 * 1000));
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      return `${Math.floor(diffHours / 24)}d ago`;
    } catch {
      return 'Recently';
    }
  };

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'NEW_REPORT':
        return {
          icon: '🗑️',
          label: 'New Report',
          bg: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
        };
      case 'TASK_ASSIGNED':
        return {
          icon: '🚚',
          label: 'Pickup Assigned',
          bg: 'bg-blue-500/15 text-blue-500 border-blue-500/30',
        };
      case 'TASK_COMPLETED':
        return {
          icon: '✨',
          label: 'Completed & Verified',
          bg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        };
      default:
        return {
          icon: '🔔',
          label: 'Update',
          bg: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
        };
    }
  };

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      {/* Real-time floating toast popup with polite live-region announcement */}
      <div aria-live="polite" aria-atomic="true">
      {latestToast && (
        <div
          role="status"
          className="fixed top-[max(5rem,calc(env(safe-area-inset-top)+4rem))] left-3 right-3 sm:left-auto sm:right-8 sm:max-w-sm sm:w-full z-50 animate-in fade-in slide-in-from-top-4 duration-300 pointer-events-auto"
        >
          <div className="p-3.5 sm:p-4 rounded-2xl glass-panel shadow-2xl border border-accent/40 bg-panel/95 backdrop-blur-xl flex items-start gap-3">
            <span className="text-2xl select-none" aria-hidden="true">{getTypeBadge(latestToast.type).icon}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  {getTypeBadge(latestToast.type).label}
                </span>
                <button
                  type="button"
                  onClick={() => setLatestToast(null)}
                  className="text-muted hover:text-ink p-1 rounded-md"
                  aria-label="Dismiss notification toast"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <h4 className="text-xs font-semibold text-ink mt-0.5 truncate">{latestToast.title}</h4>
              <p className="text-xs text-muted mt-0.5 line-clamp-2 leading-relaxed">{latestToast.message}</p>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Bell Icon Button */}
      <button
        ref={bellButtonRef}
        type="button"
        onClick={() => {
          setActionError(null);
          setIsOpen((prev) => !prev);
        }}
        className={`relative p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-all border ${
          isOpen
            ? 'bg-accent/15 border-accent text-accent shadow-[0_0_15px_rgba(20,184,138,0.25)]'
            : 'bg-glass border-line hover:border-accent/40 text-ink/80 hover:text-ink hover:bg-glass/80'
        }`}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-controls="notifications-popover"
        title={live ? 'Notifications · Live' : 'Notifications · Polling every 30 seconds'}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-bg text-[10px] font-extrabold flex items-center justify-center shadow-md motion-safe:animate-pulse"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Popover */}
      {isOpen && (
        <div
          id="notifications-popover"
          role="region"
          aria-label="Notifications panel"
          className="fixed top-[max(4.75rem,calc(env(safe-area-inset-top)+3.75rem))] left-3 right-3 sm:absolute sm:top-full sm:left-auto sm:right-0 sm:w-96 sm:mt-2 rounded-2xl glass-panel border border-line/80 shadow-2xl bg-panel/95 backdrop-blur-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        >
          {/* Header */}
          <div className="p-3.5 px-4 border-b border-line flex items-center justify-between bg-glass/50">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-accent" />
              <h3 className="font-headline font-bold text-sm text-ink">Notifications</h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-accent/20 text-accent">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {/* Sound alert toggle button */}
              <button
                onClick={toggleSound}
                className={`p-1.5 rounded-lg border transition-all flex items-center gap-1 text-[11px] cursor-pointer ${
                  soundOn
                    ? 'bg-accent/15 border-accent/40 text-accent hover:bg-accent/25'
                    : 'bg-glass border-line text-muted hover:text-ink'
                }`}
                title={
                  soundOn
                    ? 'Notification sound: Enabled (Click to mute)'
                    : 'Notification sound: Muted (Click to unmute)'
                }
                aria-label={soundOn ? 'Mute notification sound' : 'Enable notification sound'}
              >
                {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline font-mono text-[10px] font-semibold">
                  {soundOn ? 'Dong' : 'Muted'}
                </span>
              </button>

              {/* Preview sound button */}
              <button
                onClick={() => playDongSound()}
                className="p-1.5 rounded-lg border border-line bg-glass hover:bg-glass/80 text-muted hover:text-accent transition-all text-[11px] flex items-center gap-1 cursor-pointer"
                title="Preview 'Dong' chime"
                aria-label="Preview Dong notification sound"
              >
                <Music className="w-3.5 h-3.5" />
                <span className="hidden sm:inline font-mono text-[10px]">Test</span>
              </button>

              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-semibold text-accent hover:underline flex items-center gap-1 cursor-pointer ml-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark read
                </button>
              )}
            </div>
          </div>

          {/* Inline error banner instead of blocking alert() */}
          {actionError && (
            <div role="alert" className="px-4 py-2 text-xs bg-red-500/15 text-red-400 border-b border-red-500/30 flex items-center justify-between gap-2">
              <span className="truncate">{actionError}</span>
              <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error" className="p-0.5 hover:text-red-300">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* List */}
          <div className="max-h-[min(20rem,calc(100dvh-8.5rem))] overflow-y-auto divide-y divide-line/40 overscroll-contain">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-muted space-y-2">
                <Sparkles className="w-8 h-8 mx-auto text-muted/40 stroke-1" aria-hidden="true" />
                <p className="text-xs">No notifications yet for this role.</p>
              </div>
            ) : (
              notifications.map((notif) => {
                const badge = getTypeBadge(notif.type);
                return (
                  <button
                    type="button"
                    key={notif.id}
                    onClick={async () => {
                      if (!notif.is_read) await handleMarkRead(notif.id);
                      if (notif.report_id) {
                        setIsOpen(false);
                        navigate(
                          (role === 'admin' ? '/admin' : '/report') +
                            '?report=' +
                            encodeURIComponent(notif.report_id),
                        );
                      }
                    }}
                    className={`w-full text-left p-3.5 px-4 transition-colors cursor-pointer flex items-start gap-3 ${
                      notif.is_read
                        ? 'opacity-65 hover:opacity-100 hover:bg-glass/40'
                        : 'bg-accent/5 hover:bg-accent/10'
                    }`}
                  >
                    <span className="text-xl select-none mt-0.5" aria-hidden="true">{badge.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.bg}`}>
                          {badge.label}
                        </span>
                        <span className="text-[10px] font-mono text-muted">
                          {formatTimeAgo(notif.created_at)}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-ink mt-1 truncate">{notif.title}</h4>
                      <p className="text-xs text-muted mt-0.5 leading-relaxed">{notif.message}</p>
                    </div>
                    {!notif.is_read && (
                      <span
                        className="w-2 h-2 rounded-full bg-accent mt-1.5 shrink-0 shadow-[0_0_8px_rgba(20,184,138,0.6)]"
                        aria-label="Unread"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
