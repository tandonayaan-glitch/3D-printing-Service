import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, setCsrf, setUnauthorizedHandler } from './lib/api';
import { StoreProvider, useStore } from './lib/store';
import { Analytics, History } from './pages/Records';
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
  ['/upload', 'Prepare / Upload', Upload], ['/queue', 'Print Queue', Queue], ['/library', 'Library', Library],
  ['/nozzles', 'Nozzle Management', Nozzles], ['/filament', 'Extruder & Filament', Filament],
  ['/monitoring', 'Monitoring', Monitoring], ['/recovery', 'Smart Recovery', Recovery], ['/history', 'Print History', History],
  ['/analytics', 'Analytics', Analytics], ['/console', 'Advanced Console', Console], ['/connectivity', 'Printer Connectivity', Connectivity], ['/settings', 'Settings', Settings],
] as const;

interface AuthState {
  configured: boolean; authenticated: boolean; username: string | null;
  csrf: string | null; needs_setup_token: boolean;
}

export function toggleTheme() {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem('theme', dark ? 'dark' : 'light');
}
const storedTheme = localStorage.getItem('theme');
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
    <main className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-3">
        <h1 className="text-2xl font-bold">A1 Studio</h1>
        <p className="text-sm text-muted">{setup ? 'Create the administrator account.' : 'Sign in to continue.'}</p>
        {input('username', 'Username', 'text', 'username')}
        {input('password', setup ? 'Password (10+ characters)' : 'Password', 'password', setup ? 'new-password' : 'current-password')}
        {setup && input('again', 'Repeat password', 'password', 'new-password')}
        {setup && state.needs_setup_token && input('setup_token', 'Setup token (shown in the server console)')}
        {error && <p className="text-sm text-red-500" role="alert">{error}</p>}
        <button className="btn-primary w-full">{setup ? 'Create account' : 'Sign in'}</button>
      </form>
    </main>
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
      <nav className={`${open ? 'block' : 'hidden'} fixed inset-y-0 left-0 z-30 w-56 shrink-0 overflow-y-auto border-r border-line bg-panel p-3 lg:sticky lg:top-0 lg:block lg:h-screen`}>
        <div className="mb-3 px-2 text-lg font-bold">A1 Studio</div>
        {PAGES.map(([path, label]) => (
          <NavLink key={path} to={path} end className={({ isActive }) =>
            `block rounded-lg px-2.5 py-1.5 text-sm ${isActive ? 'bg-accent font-semibold text-accent-ink' : 'hover:bg-line'}`}>{label}</NavLink>
        ))}
        <div className="mt-4 border-t border-line pt-3 text-xs text-muted">
          <div className="mb-2 px-2">Signed in as {username}</div>
          <button className="btn mr-2" onClick={toggleTheme}>Theme</button>
          <button className="btn" onClick={async () => (await act('/auth/logout')) && signedOut()}>Sign out</button>
        </div>
      </nav>
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-panel px-4 py-2 text-sm">
          <button className="btn lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
          <span className="flex items-center gap-2"><i className={`h-2.5 w-2.5 rounded-full ${dot}`} />{text}</span>
          {status?.configured && (
            <NavLink to="/connectivity" className="chip hover:border-accent">
              Via {status.via.name}{status.via.type === 'gateway' && (status.via.online ? '' : ' (offline)')}
            </NavLink>
          )}
          {status?.simulated && <span className="chip !border-amber-500 font-semibold text-amber-600 dark:text-amber-400">SIMULATION — no real printer</span>}
          {status?.connected && (
            <span className="tabular-nums text-muted">
              Nozzle {status.telemetry.nozzle_temp ?? '—'}° · Bed {status.telemetry.bed_temp ?? '—'}°
              {status.telemetry.busy && ` · ${status.telemetry.progress ?? 0}%`}
            </span>
          )}
          {live.transfer && <span className="chip">Uploading {Math.round((100 * live.transfer.sent) / live.transfer.total)}%</span>}
          {status?.telemetry.busy && (
            <button className="btn-danger ml-auto" onClick={() => act('/control/stop', {}, { success: 'Stop sent' })}>Stop print</button>
          )}
        </header>
        <main className="p-3 sm:p-5">
          {status?.connected && status.telemetry.developer_mode === false && (
            <div className="card mb-4 !border-red-500 text-sm">
              Developer Mode is off, so the printer will reject control commands. Enable LAN Only Mode, then Developer Mode, on the printer.
            </div>
          )}
          <Routes>
            {PAGES.map(([path, , Component]) => <Route key={path} path={path} element={<Component />} />)}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
