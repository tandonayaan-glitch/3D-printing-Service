import { FormEvent, useEffect, useState } from 'react';
import { toggleTheme } from '../App';
import { Card, Empty, Page } from '../components/ui';
import { api, setCsrf } from '../lib/api';
import { value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Config { configured: boolean; simulator: boolean; host: string; serial: string; verify_tls: boolean; has_access_code: boolean }
type Test = Record<string, { ok: boolean; detail: string }>;
interface Diag { connected: boolean; error: string | null; firmware: string | null; developer_mode: boolean | null; wifi_signal: string | null; sdcard: boolean | null; last_report: number | null; camera_error: string | null; modules: { name: string; sw_ver: string }[]; log: { ts: number; message: string }[] }
interface Maintenance { print_hours: number; items: { id: number; task: string; interval_hours: number | null; interval_days: number | null; hours_since: number; days_since: number | null; due: boolean }[] }

function Connection() {
  const { act, toast, confirm } = useStore();
  const config = useData<Config>('/printer/config');
  const [form, setForm] = useState({ host: '', serial: '', access_code: '', verify_tls: true });
  const [test, setTest] = useState<Test | null>(null);
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (config.data) setForm((f) => ({ ...f, host: config.data!.host, serial: config.data!.serial, verify_tls: config.data!.verify_tls }));
  }, [config.data]);
  const body = () => ({ ...form, access_code: form.access_code || null });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (await act('/printer/config', body(), { method: 'PUT', success: 'Saved; connecting' })) { setForm({ ...form, access_code: '' }); config.reload(); }
  };
  const run = async () => {
    setTesting(true); setTest(null);
    try { setTest(await api<Test>('POST', '/printer/test', body())); }
    catch (e) { toast((e as Error).message, 'error'); }
    setTesting(false);
  };
  return (
    <Card title="Printer connection">
      <ol className="mb-3 list-decimal pl-5 text-sm text-muted">
        <li>On the A1 screen: Settings → LAN Only Mode on, then Developer Mode on.</li>
        <li>Note the IP address and access code shown there, and the serial number.</li>
      </ol>
      <form onSubmit={save} className="flex flex-wrap items-end gap-2 text-sm">
        <label>IP address<input className="field block" required value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="192.168.1.50" /></label>
        <label>Serial number<input className="field block" required value={form.serial} onChange={(e) => setForm({ ...form, serial: e.target.value })} /></label>
        <label>LAN access code<input className="field block" type="password" autoComplete="off" value={form.access_code} onChange={(e) => setForm({ ...form, access_code: e.target.value })} placeholder={config.data?.has_access_code ? 'stored (leave blank)' : ''} /></label>
        <label className="flex items-center gap-1.5 pb-2"><input type="checkbox" checked={form.verify_tls} onChange={(e) => setForm({ ...form, verify_tls: e.target.checked })} />Verify printer certificate</label>
        <div className="flex w-full flex-wrap gap-2">
          <button type="button" className="btn" disabled={testing} onClick={run}>{testing ? 'Testing…' : 'Test connection'}</button>
          <button className="btn-primary">Save and connect</button>
          <button type="button" className="btn" onClick={async () => { await act('/printer/reconnect', {}, { success: 'Reconnecting' }); }}>Reconnect</button>
          <button type="button" className="btn" onClick={async () => { if (!config.data?.configured || await confirm('Replace the current printer connection with the simulator?')) { await act('/printer/simulator', {}, { success: 'Simulator connected' }); config.reload(); } }}>Use simulator</button>
          {config.data?.configured && <button type="button" className="btn-danger" onClick={async () => { if (await confirm('Forget this printer and its access code?')) { await act('/printer/config', {}, { method: 'DELETE' }); config.reload(); } }}>Forget printer</button>}
        </div>
      </form>
      {test && Object.entries(test).map(([name, r]) => (
        <p key={name} className={`mt-1 text-sm ${r.ok ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{r.ok ? '✓' : '✕'} {name.toUpperCase()}: {r.detail}</p>
      ))}
    </Card>
  );
}

function Diagnostics() {
  const { data } = useData<Diag>('/printer/diagnostics', 5000);
  return (
    <Card title="Diagnostics and firmware">
      <dl className="grid grid-cols-2 gap-x-4 text-sm">
        <dt className="text-muted">Firmware</dt><dd>{value(data?.firmware)}</dd>
        <dt className="text-muted">Developer Mode</dt><dd>{data?.developer_mode === null || data?.developer_mode === undefined ? 'unknown' : data.developer_mode ? 'on' : 'off'}</dd>
        <dt className="text-muted">microSD card</dt><dd>{data?.sdcard === null || data?.sdcard === undefined ? 'unknown' : data.sdcard ? 'present' : 'missing'}</dd>
        <dt className="text-muted">Wi-Fi signal</dt><dd>{value(data?.wifi_signal)}</dd>
        <dt className="text-muted">Last report</dt><dd>{when(data?.last_report)}</dd>
        <dt className="text-muted">Camera</dt><dd>{data?.camera_error ?? 'no error'}</dd>
      </dl>
      {!!data?.modules.length && <p className="mt-2 text-xs text-muted">{data.modules.map((m) => `${m.name} ${m.sw_ver}`).join(' · ')}</p>}
      <div className="mt-3 max-h-40 overflow-auto font-mono text-xs">
        {data?.log.slice().reverse().map((l, i) => <div key={i}>{new Date(l.ts * 1000).toLocaleTimeString()} {l.message}</div>)}
      </div>
    </Card>
  );
}

function Storage() {
  const { act } = useStore();
  const [path, setPath] = useState('/');
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<{ name: string; dir: boolean; size: number }[] | null>(null);
  const { toast } = useStore();
  const load = async (p: string) => {
    setPath(p); setOpen(true); setEntries(null);
    try { setEntries((await api<{ entries: [] }>('GET', `/storage?path=${encodeURIComponent(p)}`)).entries); }
    catch (e) { toast((e as Error).message, 'error'); setEntries([]); }
  };
  return (
    <Card title="Printer storage (microSD)" actions={['/', '/cache', '/timelapse'].map((p) => <button key={p} className="btn" onClick={() => load(p)}>{p}</button>)}>
      {!open ? <Empty>Choose a folder to list.</Empty> : entries === null ? <Empty>Loading…</Empty> : !entries.length ? <Empty>Nothing here.</Empty> : (
        <ul className="max-h-60 space-y-1 overflow-auto text-sm">
          {entries.map((e) => (
            <li key={e.name} className="flex items-center gap-2">
              <span className="flex-1 truncate">{e.dir ? '📁 ' : ''}{e.name}</span>
              <span className="text-muted">{e.dir ? '' : `${(e.size / 1048576).toFixed(1)} MB`}</span>
              {!e.dir && <button className="btn" onClick={async () => { if (await act(`/storage?path=${encodeURIComponent(`${path.replace(/\/$/, '')}/${e.name}`)}`, {}, { method: 'DELETE' }).catch(() => false)) load(path); }}>Delete</button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MaintenanceCard() {
  const { act } = useStore();
  const { data, reload } = useData<Maintenance>('/maintenance');
  const [task, setTask] = useState({ task: '', hours: '', days: '' });
  return (
    <Card title={`Maintenance (${data?.print_hours ?? 0} print hours)`}>
      <ul className="space-y-1.5 text-sm">
        {data?.items.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2">
            <span className={m.due ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>{m.task}{m.due && ' — due'}</span>
            <span className="ml-auto text-xs text-muted">{m.hours_since}/{m.interval_hours ?? '–'} h · {m.days_since ?? '–'}/{m.interval_days ?? '–'} d</span>
            <button className="btn" onClick={async () => { await act(`/maintenance/${m.id}/done`); reload(); }}>Done</button>
            <button className="btn" aria-label={`Delete ${m.task}`} onClick={async () => { await act(`/maintenance/${m.id}`, {}, { method: 'DELETE' }); reload(); }}>×</button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex flex-wrap gap-2 text-sm" onSubmit={async (e) => { e.preventDefault(); if (await act('/maintenance', { task: task.task, interval_hours: Number(task.hours) || null, interval_days: Number(task.days) || null })) { setTask({ task: '', hours: '', days: '' }); reload(); } }}>
        <input className="field flex-1" required placeholder="New task" value={task.task} onChange={(e) => setTask({ ...task, task: e.target.value })} />
        <input className="field w-20" placeholder="hours" inputMode="decimal" value={task.hours} onChange={(e) => setTask({ ...task, hours: e.target.value })} />
        <input className="field w-20" placeholder="days" inputMode="decimal" value={task.days} onChange={(e) => setTask({ ...task, days: e.target.value })} />
        <button className="btn">Add</button>
      </form>
    </Card>
  );
}

function Account() {
  const { toast } = useStore();
  const [form, setForm] = useState({ current_password: '', new_password: '' });
  const [permission, setPermission] = useState('Notification' in window ? Notification.permission : 'unsupported');
  const change = async (event: FormEvent) => {
    event.preventDefault();
    try {
      setCsrf((await api<{ csrf: string }>('POST', '/auth/password', form)).csrf);
      setForm({ current_password: '', new_password: '' });
      toast('Password changed', 'success');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <Card title="Account and appearance">
      <form onSubmit={change} className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label>Current password<input className="field block" type="password" autoComplete="current-password" required value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} /></label>
        <label>New password<input className="field block" type="password" autoComplete="new-password" required minLength={10} value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} /></label>
        <button className="btn">Change password</button>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button className="btn" onClick={toggleTheme}>Toggle light/dark</button>
        {permission === 'default' && <button className="btn" onClick={() => Notification.requestPermission().then(setPermission)}>Enable browser notifications</button>}
        <span className="text-muted">
          {permission === 'granted' ? 'Browser notifications on (while a tab is open).' : permission === 'unsupported' || !window.isSecureContext ? 'Browser notifications need HTTPS or localhost; in-app alerts still show.' : permission === 'denied' ? 'Notifications are blocked in this browser.' : ''}
        </span>
      </div>
    </Card>
  );
}

export default function Settings() {
  return (
    <Page title="Settings">
      <Connection />
      <div className="grid gap-4 lg:grid-cols-2">
        <Diagnostics />
        <Storage />
        <MaintenanceCard />
        <Account />
      </div>
    </Page>
  );
}
