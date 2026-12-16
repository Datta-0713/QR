import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartColumn,
  ClipboardList,
  CookingPot,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  QrCode,
  Settings,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { formatDateLabel, greetingForNow, initials, todayIsoDate } from '../../lib/format.js';
import { useOwnerRealtime } from '../../hooks/useOwnerRealtime.js';
import { hasStoredVoicePreference, useVoiceQueue } from '../../hooks/useVoiceQueue.js';
import { useOnlineStatus } from '../../hooks/useOnline.js';
import { BrandMark, InlineAlert, Spinner } from '../ui.jsx';
import { useToast } from '../toast.jsx';

const NAV_GROUPS = [
  {
    label: 'Service',
    items: [
      { to: '/owner', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/owner/orders', label: 'Orders', icon: ClipboardList },
      { to: '/owner/preparation', label: 'Daily preparation', icon: CookingPot },
    ],
  },
  {
    label: 'Menu & floor',
    items: [
      { to: '/owner/menu', label: 'Menu', icon: UtensilsCrossed },
      { to: '/owner/tables', label: 'Tables & QR', icon: QrCode },
    ],
  },
  {
    label: 'Insights & team',
    items: [
      { to: '/owner/sales', label: 'Sales & best sellers', icon: ChartColumn },
      { to: '/owner/employees', label: 'Employees', icon: Users },
      { to: '/owner/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function ConnectionChip({ realtimeStatus, online }) {
  const map = {
    connected: { dot: 'bg-success', text: 'Live', pulse: false, danger: false },
    connecting: { dot: 'bg-amber', text: 'Connecting…', pulse: true, danger: false },
    reconnecting: { dot: 'bg-amber', text: 'Reconnecting…', pulse: true, danger: false },
    polling: { dot: 'bg-stone', text: 'Auto-refresh', pulse: false, danger: false },
    offline: { dot: 'bg-danger', text: 'Offline', pulse: false, danger: true },
  };
  const state = !online ? map.offline : map[realtimeStatus] || map.connecting;
  return (
    <span
      title={
        state.danger
          ? 'You are offline. Changes will not save until the connection returns.'
          : realtimeStatus === 'polling'
            ? 'Realtime is not configured, so this page refreshes every few seconds.'
            : 'Realtime updates are active.'
      }
      className={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-2.5 text-[12px] font-semibold sm:px-3 ${
        state.danger ? 'border-[#EFCFCB] bg-danger-soft text-danger' : 'border-line bg-surface text-ink-soft'
      }`}
    >
      <span className={`relative flex h-2 w-2`}>
        {state.pulse ? <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${state.dot}`} /> : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${state.dot}`} />
      </span>
      {state.text}
    </span>
  );
}

function SidebarContent({ owner, onNavigate }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-1">
        <BrandMark />
        <div className="min-w-0">
          <p className="text-[19px] font-extrabold leading-none tracking-[-0.02em] text-butter">Food QR</p>
          <p className="mt-1.5 truncate text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#B5A493]">Owner console</p>
        </div>
      </div>

      <nav aria-label="Owner sections" className="mt-8 flex-1 space-y-6 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#9C8B7C]">{group.label}</p>
            <ul className="space-y-1">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition-colors duration-150 ${
                        isActive ? 'bg-white/[0.08] text-butter' : 'text-[#CDBFB1] hover:bg-white/[0.05] hover:text-butter'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive ? <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-brand" /> : null}
                        <item.icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-brand' : 'text-[#9C8B7C] group-hover:text-amber'}`} aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber text-[12.5px] font-bold text-espresso">
            {initials(owner?.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-butter">{owner?.name}</p>
            <p className="truncate text-[11.5px] text-[#B5A493]">{owner?.email}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OwnerShell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const online = useOnlineStatus();
  const voice = useVoiceQueue();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const meQuery = useQuery({ queryKey: ['owner', 'me'], queryFn: () => api('/auth/owner/me'), retry: false });
  const settingsQuery = useQuery({ queryKey: ['owner', 'settings'], queryFn: () => api('/owner/settings') });
  const owner = meQuery.data?.owner;
  const settings = settingsQuery.data?.settings;
  const syncedVoice = useRef(false);

  const { status: realtimeStatus } = useOwnerRealtime({
    onEvent: (payload) => {
      voice.announce(payload);
      if (payload?.type === 'order:created' && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        toast.info(`New order ${payload.orderNumber} · ${payload.tableLabel}`, { title: 'Ticket just came in' });
      }
    },
  });

  useEffect(() => {
    document.title = 'Food QR · Owner';
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (mobileOpen) {
      const onKey = (event) => event.key === 'Escape' && setMobileOpen(false);
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    return undefined;
  }, [mobileOpen]);

  // Seed the local voice preference from restaurant settings on first visit.
  useEffect(() => {
    if (!settings || syncedVoice.current) return;
    syncedVoice.current = true;
    if (!hasStoredVoicePreference()) {
      voice.setEnabled(Boolean(settings.voice?.ownerAnnouncementsEnabled));
    }
    if (typeof settings.voice?.rate === 'number') voice.setRate(settings.voice.rate);
    if (typeof settings.voice?.volume === 'number') voice.setVolume(settings.voice.volume);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  // Re-auth failures send the owner back to sign-in.
  useEffect(() => {
    if (meQuery.error?.status === 401) {
      queryClient.clear();
      navigate('/owner/login', { replace: true });
    }
  }, [meQuery.error, navigate, queryClient]);

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      await api('/auth/owner/logout', { method: 'POST', body: {} });
    } catch {
      // Even if the session already expired, clear the local cache.
    }
    setLoggingOut(false);
    queryClient.clear();
    navigate('/owner/login', { replace: true });
  };

  if (meQuery.isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas text-sm text-muted">
        <Spinner className="h-6 w-6" />
        Opening your workspace…
      </div>
    );
  }

  if (meQuery.isError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-5">
        <div className="w-full max-w-md">
          <InlineAlert tone="danger" title="Could not open the owner console">
            {errorMessage(meQuery.error)}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => meQuery.refetch()} className="rounded-lg bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink ring-1 ring-line-strong">
                Try again
              </button>
              <button type="button" onClick={() => navigate('/owner/login', { replace: true })} className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-brand-dark">
                Go to sign in
              </button>
            </div>
          </InlineAlert>
        </div>
      </div>
    );
  }

  const timeZone = settings?.timezone || 'Asia/Kolkata';
  const greeting = greetingForNow(timeZone);
  const firstName = owner?.name?.split(' ')[0] || 'there';
  const todayLabel = formatDateLabel(todayIsoDate(timeZone));

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#owner-main" className="sr-only z-[100] rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col overflow-hidden bg-espresso px-5 py-6 lg:flex">
        <div aria-hidden="true" className="grain-warm pointer-events-none absolute inset-0 opacity-60" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand/[0.16] blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-amber/[0.08] blur-3xl" />
        <div className="relative flex h-full flex-col">
          <SidebarContent owner={owner} />
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-[13px] font-semibold text-[#CDBFB1] transition hover:bg-white/[0.06] hover:text-butter disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {loggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="no-print fixed inset-0 z-[60] lg:hidden">
          <div className="animate-fade absolute inset-0 bg-[#211B18]/60 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <div role="dialog" aria-modal="true" aria-label="Navigation" className="animate-rise absolute inset-y-0 left-0 flex w-[290px] max-w-[86vw] flex-col bg-espresso px-5 py-6 shadow-lift">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute right-4 top-5 flex h-9 w-9 items-center justify-center rounded-xl text-[#CDBFB1] hover:bg-white/10 hover:text-butter"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex h-full flex-col overflow-y-auto">
              <SidebarContent owner={owner} onNavigate={() => setMobileOpen(false)} />
              <button
                type="button"
                onClick={onLogout}
                disabled={loggingOut}
                className="mt-4 flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-[13px] font-semibold text-[#CDBFB1] transition hover:bg-white/[0.06] hover:text-butter disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                {loggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <header className="no-print sticky top-0 z-30 border-b border-line/80 bg-canvas/88 backdrop-blur-md">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-ink lg:hidden"
              >
                <MenuIcon className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold leading-tight text-ink sm:text-[15px]">
                  {greeting}, {firstName}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-muted sm:text-[12px]">{todayLabel}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <ConnectionChip realtimeStatus={realtimeStatus} online={online} />
              <button
                type="button"
                onClick={() => voice.setEnabled(!voice.enabled)}
                aria-pressed={voice.enabled}
                title={
                  !voice.speechSupported
                    ? 'Hindi speech is not supported in this browser.'
                    : voice.enabled
                      ? 'Voice announcements on — click to mute'
                      : 'Voice announcements off — click to unmute'
                }
                className={`flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition ${
                  voice.enabled ? 'border-[#EFD9B4] bg-amber-soft text-amber-deep' : 'border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                {voice.enabled ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
                <span className="hidden sm:inline">{voice.enabled ? 'Voice on' : 'Voice off'}</span>
              </button>
            </div>
          </div>
        </header>

        {!online ? (
          <div className="no-print mx-auto w-full max-w-[1280px] px-4 pt-4 sm:px-6 lg:px-8">
            <InlineAlert tone="amber" title="You are offline">
              <span className="inline-flex items-center gap-1.5">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> Showing the last loaded data. New changes will not save until your connection returns.
              </span>
            </InlineAlert>
          </div>
        ) : null}

        <main id="owner-main" className="mx-auto w-full max-w-[1280px] px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-14 lg:pt-8">
          {settingsQuery.isLoading ? (
            <div className="flex items-center gap-3 py-20 text-sm text-muted">
              <Spinner /> Preparing your workspace…
            </div>
          ) : (
            <Outlet context={{ owner, settings, storage: settingsQuery.data?.storage, refresh: () => queryClient.invalidateQueries({ queryKey: ['owner'] }), voice, realtimeStatus }} />
          )}
        </main>
      </div>
    </div>
  );
}
