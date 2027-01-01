import { Check, Folder, Radar, SunMoon, Wrench, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, Page, Segmented } from '../components/ui';
import { api, setCsrf } from '../lib/api';
import { value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { toggleTheme } from '../lib/theme';
import { useData } from '../lib/useData';

interface Config { configured: boolean; simulator: boolean; host: string; serial: string; verify_tls: boolean; has_access_code: boolean }
type Test = Record<string, { ok: boolean; detail: string }>;
interface Diag { connected: boolean; error: string | null; firmware: string | null; developer_mode: boolean | null; wifi_signal: string | null; sdcard: boolean | null; last_report: number | null; camera_error: string | null; modules: { name: string; sw_ver: string }[]; log: { ts: number; message: string }[] }
function Connection() {
  const { act, toast, confirm } = useStore();
  const config = useData<Config>('/printer/config');
  const [form, setForm] = useState({ host: '', serial: '', access_code: '', verify_tls: true });
  const [test, setTest] = useState<Test | null>(null);
  const [testing, setTesting] = useState(false);
  const [loaded, setLoaded] = useState<Config | null>(null);
  if (config.data && config.data !== loaded) {
    setLoaded(config.data);
    setForm((f) => ({ ...f, host: config.data!.host, serial: config.data!.serial, verify_tls: config.data!.verify_tls }));
  }
  const body = () => ({ ...form, access_code: form.access_code || null });
  const [found, setFound] = useState<{ serial: string; host: string; name: string; model: string }[] | null>(null);
  const [looking, setLooking] = useState(false);
  const find = async () => {
    setLooking(true); setFound(null);
    try {
      const { printers } = await api<{ printers: NonNullable<typeof found> }>('POST', '/printer/discover');
      setFound(printers);
      if (printers.length === 1) setForm((f) => ({ ...f, host: printers[0].host, serial: printers[0].serial }));
    } catch (e) { toast((e as Error).message, 'error'); }
    setLooking(false);
  };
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
        <li>Press Find my printer, then type the access code shown on that screen.</li>
      </ol>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
        <button type="button" className="btn-primary" disabled={looking} onClick={find}><Radar size={14} className={looking ? 'animate-spin' : ''} aria-hidden />{looking ? 'Listening…' : 'Find my printer'}</button>
        {found?.map((p) => (
          <button type="button" key={p.serial} className="btn" onClick={() => setForm((f) => ({ ...f, host: p.host, serial: p.serial }))}>
            Use {p.name || p.model || p.serial} ({p.host})
          </button>
        ))}
        {found && !found.length && <span className="text-muted">Nothing heard. Check the printer is on and on the same network, or type the details below.</span>}
      </div>
      <form onSubmit={save} className="flex flex-wrap items-end gap-2 text-[13px]">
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
        <p key={name} className={`mt-1 flex items-center gap-1.5 text-[13px] ${r.ok ? 'text-good' : 'text-critical'}`}>{r.ok ? <Check size={14} aria-label="ok" /> : <X size={14} aria-label="failed" />}{name.toUpperCase()}: {r.detail}</p>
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
              <span className="flex-1 truncate">{e.dir && <Folder size={13} className="mr-1.5 inline text-muted" aria-label="folder" />}{e.name}</span>
              <span className="text-muted">{e.dir ? '' : `${(e.size / 1048576).toFixed(1)} MB`}</span>
              {!e.dir && <button className="btn" onClick={async () => { if (await act(`/storage?path=${encodeURIComponent(`${path.replace(/\/$/, '')}/${e.name}`)}`, {}, { method: 'DELETE' }).catch(() => false)) load(path); }}>Delete</button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Account() {
  const { toast } = useStore();
  const google = useData<{ google?: boolean }>('/auth/state').data?.google;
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
      {google ? <p className="mb-4 text-sm text-muted">You sign in with Google. It is managed on the computer running A1 Studio.</p> : <form onSubmit={change} className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label>Current password<input className="field block" type="password" autoComplete="current-password" required value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} /></label>
        <label>New password<input className="field block" type="password" autoComplete="new-password" required minLength={10} value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} /></label>
        <button className="btn">Change password</button>
      </form>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button className="btn" onClick={toggleTheme}><SunMoon size={14} aria-hidden />Toggle light/dark</button>
        {permission === 'default' && <button className="btn" onClick={() => Notification.requestPermission().then(setPermission)}>Enable browser notifications</button>}
        <span className="text-muted">
          {permission === 'granted' ? 'Browser notifications on (while a tab is open).' : permission === 'unsupported' || !window.isSecureContext ? 'Browser notifications need HTTPS or localhost; in-app alerts still show.' : permission === 'denied' ? 'Notifications are blocked in this browser.' : ''}
        </span>
      </div>
    </Card>
  );
}

interface Attempts {
  devices: { ip: string; attempts: number; failed: number; last_seen: number; accounts: string | null }[];
  recent: { ts: number; ip: string; account: string; method: string; success: number; agent: string }[];
}

function SignIns() {
  const { data } = useData<Attempts>('/auth/attempts', 15000);
  return (
    <Card title="Sign-in attempts">
      {!data?.recent.length ? <Empty>No sign-ins recorded yet.</Empty> : (
        <div className="space-y-5 overflow-x-auto text-[13px]">
          <table className="w-full text-left">
            <caption className="label pb-1 text-left">Devices by IP address</caption>
            <thead className="text-muted"><tr><th className="pr-3 font-medium">IP</th><th className="pr-3 font-medium">Tries</th><th className="pr-3 font-medium">Failed</th><th className="pr-3 font-medium">Accounts</th><th className="font-medium">Last seen</th></tr></thead>
            <tbody>{data.devices.map((d) => (
              <tr key={d.ip} className="border-t border-line"><td className="py-1.5 pr-3 tabular-nums">{d.ip}</td><td className="pr-3">{d.attempts}</td><td className={`pr-3 ${d.failed ? 'text-critical' : ''}`}>{d.failed}</td><td className="break-all pr-3">{d.accounts ?? 'unknown'}</td><td className="text-muted">{when(d.last_seen)}</td></tr>
            ))}</tbody>
          </table>
          <table className="w-full text-left">
            <caption className="label pb-1 text-left">Last {data.recent.length} attempts</caption>
            <thead className="text-muted"><tr><th className="pr-3 font-medium">When</th><th className="pr-3 font-medium">IP</th><th className="pr-3 font-medium">Account</th><th className="pr-3 font-medium">Result</th><th className="font-medium">Device</th></tr></thead>
            <tbody>{data.recent.map((a, i) => (
              <tr key={i} className="border-t border-line align-top"><td className="py-1.5 pr-3 text-muted">{when(a.ts)}</td><td className="pr-3 tabular-nums">{a.ip}</td><td className="break-all pr-3">{a.account || 'unknown'}</td><td className={`pr-3 ${a.success ? 'text-good' : 'text-critical'}`}>{a.success ? 'Signed in' : 'Refused'} ({a.method})</td><td className="max-w-64 truncate text-muted" title={a.agent}>{a.agent}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Sessions() {
  const { act } = useStore();
  const { data, reload } = useData<{ created_at: number; last_seen: number; account?: string; current: boolean }[]>('/auth/sessions', 15000);
  return (
    <Card title="Signed-in devices">
      <ul className="divide-rows mb-3 text-[13px]">
        {data?.map((s, i) => (
          <li key={i} className="flex justify-between gap-3 py-1.5"><span>{s.current ? 'This device' : 'Another device'}{s.account && ` · ${s.account}`} · signed in {when(s.created_at)}</span><span className="text-muted">active {when(s.last_seen)}</span></li>
        ))}
      </ul>
      <button className="btn" disabled={!data || data.length < 2} onClick={async () => { if (await act('/auth/sessions/end-others', {}, { success: 'Other devices signed out' })) reload(); }}>Sign out all other devices</button>
    </Card>
  );
}

type Section = 'printer' | 'storage' | 'account';

export default function Settings() {
  const [section, setSection] = useState<Section>('printer');
  return (
    <Page title="Settings" actions={<Segmented label="Section" value={section} onChange={setSection} options={[['printer', 'Printer'], ['storage', 'Storage'], ['account', 'Account']]} />}>
      {section === 'printer' && <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><Connection /><Diagnostics /></div>}
      {section === 'storage' && <Storage />}
      {section === 'account' && <><Account /><Sessions /><SignIns /></>}
      <Link to="/maintenance" className="card flex items-center gap-3 text-[13px] hover:border-line-strong"><Wrench size={16} className="text-muted" aria-hidden /><span><b className="block">Maintenance</b><span className="text-muted">Service intervals now have their own page.</span></span></Link>
    </Page>
  );
}
