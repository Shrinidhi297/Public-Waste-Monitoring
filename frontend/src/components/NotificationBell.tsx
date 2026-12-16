import React, { useState, useEffect, useRef } from 'react';
import { Bell, CheckCheck, Sparkles, Trash2, X, ExternalLink, Volume2, VolumeX, Music } from 'lucide-react';
import { api, AppNotification, isNotificationForUser } from '../lib/api';
import { useAuthRole } from '../hooks/useAuthRole';
import { playDongSound, isSoundEnabled, setSoundEnabled } from '../lib/sound';

export function NotificationBell() {
  const { role, userId, isLoaded } = useAuthRole();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [latestToast, setLatestToast] = useState<AppNotification | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const dropdownRef = useRef<HTMLDivElement>(null);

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

  const refreshNotifications = async () => {
    try {
      const res = await api.getNotifications(effectiveRole, false, userId);
      setNotifications(res.notifications);
      setUnreadCount(res.unread_count);
    } catch (e) {
      console.warn('Failed fetching notifications', e);
    }
  };

  useEffect(() => {
    if (!isLoaded) return;

    let toastTimer: ReturnType<typeof setTimeout> | null = null;
    setNotifications([]);
    setUnreadCount(0);
    setLatestToast(null);
    refreshNotifications();

    // Subscribe to user-scoped real-time notifications
    const unsubscribe = api.subscribeNotifications(
      (notif) => {
        // Strict defense-in-depth recipient check
        if (!isNotificationForUser(notif, userId, effectiveRole)) {
          return;
        }

        setNotifications((prev) => {
          if (prev.some((n) => n.id === notif.id)) return prev;
          setUnreadCount((c) => c + 1);
          return [notif, ...prev];
        });

        // Play "Dong" notification sound
        playDongSound();

        // Trigger floating real-time toast
        setLatestToast(notif);
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          setLatestToast(null);
        }, 5000);
      },
      { userId, role: effectiveRole }
    );

    // Close dropdown on click outside
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    // Refresh on tab focus / visibility return (recovers from mobile sleep)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshNotifications();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      unsubscribe();
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [effectiveRole, userId, isLoaded]);

  const handleMarkRead = async (id: string) => {
    await api.markNotificationRead(id, userId, effectiveRole);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead(effectiveRole, userId);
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
      {/* Real-time floating toast popup */}
      {latestToast && (
        <div className="fixed top-[max(5rem,calc(env(safe-area-inset-top)+4rem))] left-3 right-3 sm:left-auto sm:right-8 sm:max-w-sm sm:w-full z-50 animate-in fade-in slide-in-from-top-4 duration-300 pointer-events-auto">
          <div className="p-3.5 sm:p-4 rounded-2xl glass-panel shadow-2xl border border-accent/40 bg-panel/95 backdrop-blur-xl flex items-start gap-3">
            <span className="text-2xl select-none">{getTypeBadge(latestToast.type).icon}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  {getTypeBadge(latestToast.type).label}
                </span>
                <button
                  onClick={() => setLatestToast(null)}
                  className="text-muted hover:text-ink p-0.5 rounded-md"
                  aria-label="Dismiss toast"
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

      {/* Bell Icon Button */}
      <button
        onClick={() => {
          setIsOpen((prev) => {
            if (!prev) refreshNotifications();
            return !prev;
          });
        }}
        className={`relative p-2 rounded-xl transition-all border ${
          isOpen
            ? 'bg-accent/15 border-accent text-accent shadow-[0_0_15px_rgba(20,184,138,0.25)]'
            : 'bg-glass border-line hover:border-accent/40 text-ink/80 hover:text-ink hover:bg-glass/80'
        }`}
        aria-label="Notifications"
        title="Open notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-bg text-[10px] font-extrabold flex items-center justify-center shadow-md animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Popover */}
      {isOpen && (
        <div className="fixed top-[max(4.75rem,calc(env(safe-area-inset-top)+3.75rem))] left-3 right-3 sm:absolute sm:top-full sm:left-auto sm:right-0 sm:w-96 sm:mt-2 rounded-2xl glass-panel border border-line/80 shadow-2xl bg-panel/95 backdrop-blur-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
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
                title={soundOn ? 'Notification sound: Enabled (Click to mute)' : 'Notification sound: Muted (Click to unmute)'}
                aria-label={soundOn ? 'Mute notification sound' : 'Enable notification sound'}
              >
                {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline font-mono text-[10px] font-semibold">{soundOn ? 'Dong' : 'Muted'}</span>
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

          {/* List */}
          <div className="max-h-[min(20rem,calc(100dvh-8.5rem))] overflow-y-auto divide-y divide-line/40 overscroll-contain">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-muted space-y-2">
                <Sparkles className="w-8 h-8 mx-auto text-muted/40 stroke-1" />
                <p className="text-xs">No notifications yet for this role.</p>
              </div>
            ) : (
              notifications.map((notif) => {
                const badge = getTypeBadge(notif.type);
                return (
                  <div
                    key={notif.id}
                    onClick={() => !notif.is_read && handleMarkRead(notif.id)}
                    className={`p-3.5 px-4 transition-colors cursor-pointer flex items-start gap-3 ${
                      notif.is_read
                        ? 'opacity-65 hover:opacity-100 hover:bg-glass/40'
                        : 'bg-accent/5 hover:bg-accent/10'
                    }`}
                  >
                    <span className="text-xl select-none mt-0.5">{badge.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.bg}`}>
                          {badge.label}
                        </span>
                        <span className="text-[10px] font-mono text-muted">{formatTimeAgo(notif.created_at)}</span>
                      </div>
                      <h4 className="text-xs font-bold text-ink mt-1 truncate">{notif.title}</h4>
                      <p className="text-xs text-muted mt-0.5 leading-relaxed">{notif.message}</p>
                    </div>
                    {!notif.is_read && (
                      <span
                        className="w-2 h-2 rounded-full bg-accent mt-1.5 shrink-0 shadow-[0_0_8px_rgba(20,184,138,0.6)]"
                        title="Unread"
                      />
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
