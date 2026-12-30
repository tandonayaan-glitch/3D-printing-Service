import {
  Activity, BarChart3, Box, Cable, Gauge, History as HistoryIcon, LayoutDashboard, Library as LibraryIcon, Maximize, ListOrdered, LogOut,
  Menu, Move3d, Palette, Settings as SettingsIcon, ShieldCheck, SlidersHorizontal, SunMoon, Terminal, Upload as UploadIcon, Wrench, type LucideIcon,
} from 'lucide-react';
import { FormEvent, lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AccentPicker } from './components/Accent';
import { api, setCsrf, setUnauthorizedHandler } from './lib/api';
import { StoreProvider, useStore } from './lib/store';
import { Analytics, History } from './pages/Records';
// The 3D tools are large, so they load only when opened.
const ColorStudio = lazy(() => import('./pages/ColorStudio'));
import Connectivity from './pages/Connectivity';
import Console from './pages/Console';
import Control from './pages/Control';
import Dashboard from './pages/Dashboard';
import Filament from './pages/Filament';
import Library, { Upload } from './pages/Files';
import Monitoring from './pages/Monitoring';
import Movement from './pages/Movement';
import Nozzles from './pages/Nozzles';
import Queue from './pages/Queue';
import Recovery from './pages/Recovery';
import Settings from './pages/Settings';

const PAGES = [
  ['/', 'Dashboard', Dashboard], ['/control', 'Printer Control', Control], ['/movement', 'XYZ Movement', Movement],
  ['/colour', 'Colour Studio', ColorStudio], ['/upload', 'Prepare / Upload', Upload], ['/queue', 'Print Queue', Queue], ['/library', 'Library', Library],
  ['/nozzles', 'Nozzle Management', Nozzles], ['/filament', 'Extruder & Filament', Filament],
  ['/monitoring', 'Monitoring', Monitoring], ['/recovery', 'Smart Recovery', Recovery], ['/history', 'Print History', History],
  ['/analytics', 'Analytics', Analytics], ['/console', 'Advanced Console', Console], ['/connectivity', 'Printer Connectivity', Connectivity], ['/settings', 'Settings', Settings],
] as const;

const ICONS: Record<string, LucideIcon> = {
  '/': LayoutDashboard, '/control': SlidersHorizontal, '/movement': Move3d, '/upload': UploadIcon, '/queue': ListOrdered,
  '/library': LibraryIcon, '/nozzles': Wrench, '/filament': Box, '/monitoring': Activity, '/recovery': ShieldCheck,
  '/history': HistoryIcon, '/colour': Palette, '/analytics': BarChart3, '/console': Terminal, '/connectivity': Cable, '/settings': SettingsIcon,
};
const TINTS: Record<string, string> = { Control: '#10b981', Printing: '#8b5cf6', Insights: '#3b82f6', System: '#f59e0b' };
const GROUPS: [string, string[]][] = [
  ['Control', ['/', '/control', '/movement', '/filament', '/nozzles']],
  ['Printing', ['/colour', '/upload', '/queue', '/library']],
  ['Insights', ['/monitoring', '/recovery', '/history', '/analytics']],
  ['System', ['/connectivity', '/console', '/settings']],
];

interface AuthState {
  configured: boolean; authenticated: boolean; username: string | null;
  csrf: string | null; needs_setup_token: boolean;
}

export function toggleTheme() {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* not persisted */ }
}
let storedTheme: string | null = null;
try { storedTheme = localStorage.getItem('theme'); } catch { /* use the system preference */ }
document.documentElement.classList.toggle('dark',
  storedTheme ? storedTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);

export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const refresh = useCallback(() => api<AuthState>('GET', '/auth/state').then((state) => {
    setCsrf(state.csrf ?? '');
    setAuth(state);
  }), []);
  useEffect(() => { setUnauthorizedHandler(() => void refresh()); void refresh(); }, [refresh]);

  if (!auth) return <p className="p-8 text-center text-muted">Loading…</p>;
  if (!auth.authenticated) return <SignIn state={auth} done={refresh} />;
  return <StoreProvider><Shell username={auth.username!} signedOut={refresh} /></StoreProvider>;
}

function SignIn({ state, done }: { state: AuthState; done: () => void }) {
  const [form, setForm] = useState({ username: '', password: '', again: '', setup_token: '' });
  const [error, setError] = useState('');
  const setup = !state.configured;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (setup && form.password !== form.again) return setError('Passwords do not match');
    try {
      await api('POST', setup ? '/auth/setup' : '/auth/login', {
        username: form.username, password: form.password, setup_token: form.setup_token || null,
      });
      done();
    } catch (e) { setError((e as Error).message); }
  };
  const input = (key: keyof typeof form, label: string, type = 'text', autoComplete = 'off') => (
    <label className="block">
      <span className="label">{label}</span>
      <input className="field mt-1 w-full" type={type} autoComplete={autoComplete} required value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden flex-col justify-between p-12 text-white lg:flex" style={{ background: 'linear-gradient(145deg,#064e3b,#0f766e 55%,#1e3a8a)' }}>
        <Brand />
        <div>
          <h2 className="max-w-md text-4xl font-bold leading-tight">Your Bambu Lab A1, under your control.</h2>
          <p className="mt-3 max-w-md text-white/75">Live monitoring, precise movement, a safe print queue and recovery help. Private, on your own network.</p>
        </div>
        <p className="text-sm text-white/60">LAN only. Never expose it to the internet.</p>
      </section>
      <section className="grid place-items-center p-4">
        <form onSubmit={submit} className="card w-full max-w-sm space-y-4 !p-7">
          <div className="lg:hidden"><Brand /></div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{setup ? 'Welcome' : 'Welcome back'}</h1>
            <p className="text-sm text-muted">{setup ? 'Create the administrator account.' : 'Sign in to continue.'}</p>
          </div>
          {input('username', 'Username', 'text', 'username')}
          {input('password', setup ? 'Password (10+ characters)' : 'Password', 'password', setup ? 'new-password' : 'current-password')}
          {setup && input('again', 'Repeat password', 'password', 'new-password')}
          {setup && state.needs_setup_token && input('setup_token', 'Setup token (shown in the server console)')}
          {error && <p className="text-sm text-red-500" role="alert">{error}</p>}
          <button className="btn-primary w-full !py-2.5">{setup ? 'Create account' : 'Sign in'}</button>
        </form>
      </section>
    </main>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-xl text-sm font-black text-white shadow-lg" style={{ background: 'linear-gradient(135deg,#10b981,#0d9488)' }}>A1</span>
      <span className="text-lg font-bold tracking-tight">A1 Studio</span>
    </div>
  );
}

function Shell({ username, signedOut }: { username: string; signedOut: () => void }) {
  const { live, socketOpen, act } = useStore();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const status = live.status;
  const [dot, text] = !socketOpen ? ['bg-red-500', 'Server unreachable']
    : !status?.configured ? ['bg-gray-400', 'No printer configured']
    : status.connected ? ['bg-green-500', status.telemetry.gcode_state ?? 'Connected']
    : ['bg-red-500', 'Printer disconnected'];
  return (
    <div className="min-h-screen lg:flex">
      <nav className={`${open ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-30 w-64 shrink-0 flex-col border-r border-line bg-panel lg:sticky lg:top-0 lg:flex lg:h-screen`}>
        <div className="px-5 py-4"><Brand /></div>
        <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-3">
          {GROUPS.map(([group, paths]) => (
            <div key={group}>
              <div className="label px-3 pb-1">{group}</div>
              {paths.map((path) => {
                const label = PAGES.find((p) => p[0] === path)![1];
                const Icon = ICONS[path];
                return (
                  <NavLink key={path} to={path} end className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${isActive ? 'bg-accent/15 font-semibold text-accent' : 'text-muted hover:bg-panel-2 hover:text-ink'}`}>
                    <Icon size={18} aria-hidden style={{ color: TINTS[group] }} />{label}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </div>
        <div className="border-t border-line px-3 pt-3"><AccentPicker /></div>
        <div className="flex items-center gap-2 p-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-accent/15 text-sm font-bold uppercase text-accent">{username[0]}</span>
          <span className="min-w-0 flex-1 truncate text-sm"><span className="sr-only">Signed in as </span>{username}</span>
          <button className="btn !px-2.5" onClick={toggleTheme} aria-label="Theme" title="Light / dark"><SunMoon size={16} /></button>
          <button className="btn !px-2.5" aria-label="Sign out" title="Sign out" onClick={async () => (await act('/auth/logout')) && signedOut()}><LogOut size={16} /></button>
        </div>
      </nav>
      {open && <div className="fixed inset-0 z-20 bg-black/50 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex min-h-16 flex-wrap items-center gap-2.5 border-b border-line bg-panel/80 px-4 py-2.5 text-sm backdrop-blur-xl sm:px-6">
          <button className="btn !px-2.5 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
          <span className="chip !py-1.5"><i className={`h-2 w-2 rounded-full ${dot} ${status?.connected ? 'animate-pulse' : ''}`} />{text}</span>
          {status?.configured && (
            <NavLink to="/connectivity" className="chip !hidden !py-1.5 hover:border-accent sm:!inline-flex">
              <Cable size={13} aria-hidden />Via {status.via.name}{status.via.type === 'gateway' && (status.via.online ? '' : ' (offline)')}
            </NavLink>
          )}
          {status?.simulated && <span className="chip !border-amber-500/60 !py-1.5 text-amber-600 dark:text-amber-400">SIMULATION<span className="hidden sm:inline"> — no real printer</span></span>}
          {status?.connected && (
            <span className="chip !hidden !py-1.5 tabular-nums md:!inline-flex">
              <Gauge size={13} aria-hidden />Nozzle {status.telemetry.nozzle_temp ?? '—'}° · Bed {status.telemetry.bed_temp ?? '—'}°
              {status.telemetry.busy && ` · ${status.telemetry.progress ?? 0}%`}
            </span>
          )}
          {live.transfer && <span className="chip">Uploading {Math.round((100 * live.transfer.sent) / live.transfer.total)}%</span>}
          <div className="ml-auto flex gap-2">
            {status?.telemetry.busy && (
              <button className="btn-danger" onClick={() => act('/control/stop', {}, { success: 'Stop sent' })}>Stop print</button>
            )}
            <button className="btn !px-2.5" aria-label="Full screen" title="Full screen"
              onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
              <Maximize size={16} />
            </button>
          </div>
        </header>
        <main className="p-4 sm:p-6">
          {status?.connected && status.telemetry.developer_mode === false && (
            <div className="card mb-4 !border-red-500 text-sm">
              Developer Mode is off, so the printer will reject control commands. Enable LAN Only Mode, then Developer Mode, on the printer.
            </div>
          )}
          <Suspense fallback={<p className="p-8 text-center text-muted">Loading…</p>}>
          <Routes>
            {PAGES.map(([path, , Component]) => <Route key={path} path={path} element={<Component />} />)}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
