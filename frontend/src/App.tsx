import { Bell, CircleStop, FlaskConical, Maximize, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, LogOut, LayoutDashboard, Library, Palette, SlidersHorizontal, Layers3, ListOrdered, Gauge } from 'lucide-react';
import { FormEvent, lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { BedClear } from './components/BedClear';
import { Notice } from './components/Notice';
import { SyncButton } from './components/SyncButton';
import { Badge, Skeleton } from './components/ui';
import { api, setCsrf, setUnauthorizedHandler } from './lib/api';
import { duration, when } from './lib/format';
import { StoreProvider, useStore } from './lib/store';
import { ACCENTS, initTheme, setAccent, stored, toggleTheme, write } from './lib/theme';
import type { AppEvent } from './lib/types';
import { useData } from './lib/useData';
import Ams from './pages/Ams';
import Connectivity from './pages/Connectivity';
import Console from './pages/Console';
import Control from './pages/Control';
import Dashboard from './pages/Dashboard';
import Filament from './pages/Filament';
import Live from './pages/Live';
import LibraryPage from './pages/Files';
import Maintenance from './pages/Maintenance';
import Monitoring from './pages/Monitoring';
import Movement from './pages/Movement';
import Nozzles from './pages/Nozzles';
import { Calendar, ClearHistory, Costs } from './pages/Extras';
import { AllReadings, AmsOptions, CalibrationPage, CameraOptions, Network, PrintOptions } from './pages/PrinterInfo';
import PrinterScreen from './pages/PrinterScreen';
import Queue from './pages/Queue';
import { Analytics, History } from './pages/Records';
import Recovery from './pages/Recovery';
import Settings from './pages/Settings';
import Setup from './pages/Setup';
import Upload from './pages/Upload';
import { CommandMenu } from './shell/CommandMenu';
import { HUES, ITEMS, NAV } from './shell/nav';
import { SimPanel } from './shell/SimPanel';

// The 3D tools are large, so they load only when opened.
const ColorStudio = lazy(() => import('./pages/ColorStudio'));

initTheme();

const ROUTES: [string, React.ComponentType][] = [
  ['/', Dashboard], ['/live', Live], ['/ams', Ams], ['/control', Control], ['/movement', Movement], ['/colour', ColorStudio], ['/upload', Upload], ['/queue', Queue],
  ['/library', LibraryPage], ['/nozzles', Nozzles], ['/filament', Filament], ['/screen', PrinterScreen], ['/network', Network], ['/options', PrintOptions], ['/costs', Costs], ['/calendar', Calendar], ['/clears', ClearHistory], ['/ams-options', AmsOptions], ['/calibration', CalibrationPage], ['/camera', CameraOptions], ['/readings', AllReadings], ['/monitoring', Monitoring], ['/recovery', Recovery],
  ['/history', History], ['/analytics', Analytics], ['/maintenance', Maintenance], ['/console', Console], ['/connectivity', Connectivity], ['/settings', Settings], ['/setup', Setup],
];

interface AuthState {
  configured: boolean; authenticated: boolean; username: string | null;
  csrf: string | null; needs_setup_token: boolean; google?: boolean;
}

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => api<AuthState>('GET', '/auth/state').then((state) => {
    setCsrf(state.csrf ?? '');
    setError('');
    setAuth(state);
  }).catch((e: Error) => setError(e.message)), []);
  useEffect(() => { setUnauthorizedHandler(() => void refresh()); void refresh(); }, [refresh]);

  if (!auth) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        {error ? (
          <div><p className="font-semibold">A1 Studio is not responding</p><p className="mb-3 text-[13px] text-muted">{error}</p><button className="btn" onClick={() => void refresh()}>Try again</button></div>
        ) : <Brand />}
      </div>
    );
  }
  if (!auth.authenticated) return <SignIn state={auth} done={refresh} />;
  return <StoreProvider><Shell username={auth.username!} signedOut={refresh} /></StoreProvider>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center justify-center gap-2.5">
      <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden>
        <rect width="24" height="24" rx="6" fill="var(--accent)" />
        <path d="M6 7h12M8 7v3.5h8V7M11 10.5l1 2 1-2M6.5 17.5h11M9 17.5v-2h6v2" stroke="var(--accent-text)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && <span className="text-[15px] font-semibold tracking-tight">A1 Studio</span>}
    </div>
  );
}

function GoogleSignIn() {
  const refused = new URLSearchParams(window.location.search).get('signin') === 'refused';
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden p-4">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-70"
        style={{ background: 'radial-gradient(40rem 30rem at 15% 10%, color-mix(in srgb, var(--accent) 28%, transparent), transparent 70%), radial-gradient(36rem 28rem at 90% 95%, color-mix(in srgb, var(--accent) 20%, transparent), transparent 70%)' }} />
      <div className="page-enter relative w-full max-w-sm">
        <div className="card !rounded-3xl !p-8 text-center" style={{ boxShadow: 'var(--shadow-pop)' }}>
          <Brand />
          <h1 className="mt-8 text-[28px] font-semibold leading-tight tracking-[-0.03em]">Welcome back</h1>
          <p className="mt-2 text-[13px] text-muted">Sign in to your printer studio.</p>
          {refused && (
            <p className="mt-5 rounded-xl bg-critical/10 px-3 py-2 text-[13px] text-critical" role="alert">Sign-in failed. Please try again.</p>
          )}
          <a href="/api/auth/google/start" className="mt-7 flex h-12 w-full items-center justify-center gap-3 rounded-full border border-[#747775] bg-white text-sm font-semibold text-[#1f1f1f] transition hover:-translate-y-px hover:shadow-lg">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            Sign in with Google
          </a>
        </div>
      </div>
    </main>
  );
}

function SignIn({ state, done }: { state: AuthState; done: () => void }) {
  const [form, setForm] = useState({ username: '', password: '', again: '', setup_token: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setup = !state.configured;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (setup && form.password !== form.again) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api('POST', setup ? '/auth/setup' : '/auth/login', {
        username: form.username, password: form.password, setup_token: form.setup_token || null,
      });
      done();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  if (state.google) return <GoogleSignIn />;
  const input = (key: keyof typeof form, label: string, type = 'text', autoComplete = 'off') => (
    <label className="block">
      <span className="text-[13px] font-medium">{label}</span>
      <input className="field mt-1 !h-9 w-full" type={type} autoComplete={autoComplete} required value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="page-enter w-full max-w-[340px]">
        <Brand />
        <h1 className="mt-6 text-center text-xl font-semibold tracking-tight">{setup ? 'Create your account' : 'Sign in'}</h1>
        <p className="mt-1 text-center text-[13px] text-muted">{setup ? 'One administrator, stored on this computer.' : 'Your printer, on your own network.'}</p>
        <form onSubmit={submit} className="card mt-5 space-y-3 !p-5">
          {input('username', 'Username', 'text', 'username')}
          {input('password', setup ? 'Password (10+ characters)' : 'Password', 'password', setup ? 'new-password' : 'current-password')}
          {setup && input('again', 'Repeat password', 'password', 'new-password')}
          {setup && state.needs_setup_token && input('setup_token', 'Setup token (shown in the server console)')}
          {error && <p className="text-[13px] text-critical" role="alert">{error}</p>}
          <button className="btn-primary !h-9 w-full" disabled={busy}>{setup ? 'Create account' : 'Sign in'}</button>
        </form>
        <p className="mt-4 text-center text-xs text-muted">LAN only. Never expose A1 Studio to the internet.</p>
      </div>
    </main>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const { events } = useStore();
  const [seen, setSeen] = useState(0);
  return (
    <div className="relative">
      <button className="btn-ghost btn-icon relative" aria-label="Notifications" title="Notifications" aria-expanded={open} onClick={() => { setOpen(!open); setSeen(events); }}>
        <Bell size={16} />
        {events > seen && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" />}
      </button>
      {open && <><div className="fixed inset-0 z-30" onClick={() => setOpen(false)} /><NotificationList close={() => setOpen(false)} /></>}
    </div>
  );
}

function NotificationList({ close }: { close: () => void }) {
  const { data } = useData<AppEvent[]>('/events');
  return (
    <div className="popover fixed right-2 top-13 z-40 w-[min(22rem,calc(100vw-1rem))]">
      <div className="flex items-center justify-between border-b border-line px-3 py-2"><b className="text-[13px]">Activity</b><Link className="text-xs text-accent" to="/monitoring" onClick={close}>Monitoring</Link></div>
      <ul className="divide-rows max-h-96 overflow-y-auto">
        {data?.slice(0, 30).map((e) => (
          <li key={e.id} className="flex gap-2 px-3 py-2 text-[13px]">
            <i className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${e.level === 'error' ? 'bg-critical' : e.level === 'warning' ? 'bg-warning' : e.level === 'success' ? 'bg-good' : 'bg-line-strong'}`} />
            <span className="min-w-0"><span className="block">{e.message}</span><span className="block text-xs text-muted">{when(e.ts)}</span></span>
          </li>
        ))}
        {data && !data.length && <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing has happened yet.</li>}
      </ul>
    </div>
  );
}

const STATE_DOT: Record<string, string> = { PAUSE: 'bg-warning', FAILED: 'bg-critical' };

function ConnectionStatus() {
  const { live, socketOpen } = useStore();
  const status = live.status;
  const [tone, text] = !socketOpen ? ['bg-critical', 'Server unreachable']
    : !status?.configured ? ['bg-line-strong', 'No printer configured']
    : status.connected ? [STATE_DOT[status.telemetry.gcode_state ?? ''] ?? 'bg-good', status.telemetry.gcode_state ?? 'Connected']
    : ['bg-critical', 'Printer disconnected'];
  const t = status?.telemetry;
  return (
    <Link to="/connectivity" className="chip !h-8 !gap-2 !px-2.5 hover:border-line-strong" title={status?.configured ? `Via ${status.via.name}` : undefined}>
      <i className={`h-2 w-2 rounded-full ${tone}`} />
      <span className="max-w-40 truncate">{text}</span>
      {status?.connected && t && (
        <span className="hidden items-center gap-2 border-l border-line pl-2 tabular-nums text-muted md:flex">
          <span>{t.nozzle_temp ?? '—'}°<span className="opacity-60"> nozzle</span></span>
          <span>{t.bed_temp ?? '—'}°<span className="opacity-60"> bed</span></span>
          {t.busy && <span className="text-ink">{t.progress ?? 0}%</span>}
        </span>
      )}
    </Link>
  );
}

function Shell({ username, signedOut }: { username: string; signedOut: () => void }) {
  const { live, act } = useStore();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(() => stored('sidebar') === 'collapsed');
  const [command, setCommand] = useState(false);
  const [sim, setSim] = useState(false);
  const [accent, setAccentState] = useState(document.documentElement.dataset.accent ?? 'iris');
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const location = useLocation();
  const status = live.status;
  const current = ITEMS.find((i) => i.path === location.pathname);

  // Close the mobile drawer on navigation.
  const [path, setPath] = useState(location.pathname);
  if (path !== location.pathname) { setPath(location.pathname); setDrawer(false); }

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCommand((v) => !v); }
      if (e.key === 'Escape') { setDrawer(false); setSim(false); }
    };
    window.addEventListener('keydown', keys);
    const watch = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    watch.observe(document.documentElement, { attributeFilter: ['class'] });
    return () => { window.removeEventListener('keydown', keys); watch.disconnect(); };
  }, []);
  useEffect(() => { document.title = `${current?.label ?? 'A1 Studio'} · A1 Studio`; }, [current]);

  const narrow = collapsed && !drawer;
  const collapse = () => { write('sidebar', collapsed ? 'open' : 'collapsed'); setCollapsed(!collapsed); };

  return (
    <div className="min-h-screen lg:flex">
      <nav aria-label="Main" className={`${drawer ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-40 shrink-0 flex-col border-r border-line bg-panel transition-[width] duration-150 lg:sticky lg:top-0 lg:flex lg:h-screen ${narrow ? 'w-14' : 'w-60'}`}>
        <div className={`flex h-14 items-center ${narrow ? 'justify-center' : 'justify-between pl-4 pr-2'}`}>
          {!narrow && <Brand />}
          <button className="btn-ghost btn-icon !hidden lg:!inline-flex" onClick={collapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3">
          {NAV.map(([group, items]) => (
            <div key={group} className={narrow ? 'border-t border-line py-1.5 first:border-0' : 'pt-2'}>
              {!narrow && <div className="label px-2 pb-1" style={{ color: `color-mix(in srgb, ${HUES[group]} 72%, var(--text))` }}>{group}</div>}
              {items.map(({ path: to, label, icon: Icon }) => (
                <NavLink key={to} to={to} end title={narrow ? label : undefined} aria-label={label} style={{ ['--hue' as string]: HUES[group] }} className={({ isActive }) =>
                  `relative flex h-8 items-center gap-2.5 rounded-md lg:h-7 text-[13px] font-medium transition-colors ${narrow ? 'justify-center' : 'px-2'} ${isActive ? 'nav-active text-ink' : 'text-muted hover:bg-panel-2 hover:text-ink'}`}>
                  {({ isActive }) => (<>
                    {isActive && <i className="absolute inset-y-1.5 -left-2 w-1 rounded-r" style={{ background: HUES[group] }} />}
                    <Icon size={16} className="shrink-0" style={{ color: HUES[group] }} aria-hidden />
                    {!narrow && label}
                  </>)}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        {!narrow && (
          <div className="flex items-center justify-between border-t border-line px-4 py-2" role="group" aria-label="Accent colour">
            <span className="text-xs text-muted">Accent</span>
            <span className="flex gap-1.5">
              {ACCENTS.map(([name, hex]) => (
                <button key={name} aria-label={`${name} accent`} aria-pressed={accent === name} title={name}
                  className={`h-4 w-4 cursor-pointer rounded-full ${accent === name ? 'ring-2 ring-ink/70 ring-offset-2 ring-offset-panel' : ''}`}
                  style={{ background: hex }} onClick={() => { setAccent(name); setAccentState(name); }} />
              ))}
            </span>
          </div>
        )}
        <div className={`flex items-center gap-2 border-t border-line p-2 ${narrow ? 'flex-col' : ''}`}>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-panel-2 text-xs font-semibold uppercase">{username[0]}</span>
          {!narrow && <span className="min-w-0 flex-1 truncate text-[13px]"><span className="sr-only">Signed in as </span>{username}</span>}
          <button className="btn-ghost btn-icon" aria-label="Sign out" title="Sign out" onClick={async () => (await act('/auth/logout')) && signedOut()}><LogOut size={15} /></button>
        </div>
      </nav>
      {drawer && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setDrawer(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-panel px-3 sm:px-5">
          <button className="btn-ghost btn-icon lg:!hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu size={18} /></button>
          <ConnectionStatus />
          <SyncButton />
          {status?.configured && <BedClear />}
          {live.transfer && <Badge tone="accent">Uploading {Math.round((100 * live.transfer.sent) / Math.max(1, live.transfer.total))}%</Badge>}
          <Notice />
          <div className="ml-auto flex items-center gap-1">
            {status?.telemetry.busy && (
              <button className="btn-danger mr-1" onClick={() => act('/control/stop', {}, { success: 'Stop sent' })}><CircleStop size={15} aria-hidden /><span className="hidden sm:inline">Stop print</span><span className="sr-only sm:hidden">Stop print</span></button>
            )}
            <button className="btn !hidden !text-muted md:!inline-flex" onClick={() => setCommand(true)}><Search size={14} aria-hidden />Search<kbd className="ml-2 text-[11px]">Ctrl K</kbd></button>
            <Notifications />
            <button className="btn-ghost btn-icon" onClick={toggleTheme} aria-label="Theme" title="Light / dark">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="btn-ghost btn-icon !hidden sm:!inline-flex" aria-label="Full screen" title="Full screen"
              onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
              <Maximize size={15} />
            </button>
          </div>
        </header>
        {status?.simulated && (
          <div className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-xs sm:px-5" role="status">
            <FlaskConical size={14} className="shrink-0 text-warning" aria-hidden />
            <span><b>SIMULATION</b> — no real printer. Every reading is made up.</span>
            <button className="btn ml-auto !h-6 !px-2 !text-xs" onClick={() => setSim(true)}>Scenarios</button>
          </div>
        )}
        <main className="flex-1 p-3 pb-20 sm:p-5 lg:pb-5">
          {status?.connected && status.telemetry.developer_mode === false && (
            <div className="card mb-4 !border-critical text-[13px]" role="alert">
              Developer Mode is off, so the printer will reject control commands. Enable LAN Only Mode, then Developer Mode, on the printer.
            </div>
          )}
          <Suspense fallback={<div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-[60vh]" /></div>}>
            <Routes>
              {ROUTES.map(([route, Component]) => <Route key={route} path={route} element={<Component />} />)}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        {status?.telemetry.busy && location.pathname !== '/' && (
          <Link to="/" className="fixed bottom-16 left-3 z-20 flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5 text-xs sm:hidden" style={{ boxShadow: 'var(--shadow-pop)' }}>
            <i className="h-2 w-2 rounded-full bg-good" />{status.telemetry.progress ?? 0}% · {duration((status.telemetry.remaining_min ?? 0) * 60)} left
          </Link>
        )}
      </div>

      <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-8 border-t border-line bg-panel lg:hidden">
        {([['/', 'Home', LayoutDashboard], ['/control', 'Printer', SlidersHorizontal], ['/ams', 'AMS', Layers3], ['/queue', 'Queue', ListOrdered], ['/readings', 'Details', Gauge], ['/colour', 'Studio', Palette], ['/library', 'Files', Library]] as const).map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${isActive ? 'text-accent' : 'text-muted'}`}>
            <Icon size={18} aria-hidden />{label}
          </NavLink>
        ))}
        <button className="flex cursor-pointer flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted" onClick={() => setDrawer(true)}><Menu size={18} aria-hidden />More</button>
      </nav>

      <CommandMenu open={command} close={() => setCommand(false)} />
      {sim && <SimPanel close={() => setSim(false)} />}
    </div>
  );
}
