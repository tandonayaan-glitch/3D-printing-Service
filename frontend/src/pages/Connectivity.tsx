import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, Page } from '../components/ui';
import { api } from '../lib/api';
import { duration, value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Capabilities } from '../lib/types';

interface Gateway {
  id: string; name: string; address: string | null; online: boolean; selected: boolean; heartbeat: number | null;
  uptime: number | null; simulated: boolean; capabilities: Capabilities;
  printer: { connected: boolean; error: string | null; serial: string | null } | null;
  info: { hardware_type?: string; hardware_model?: string; os?: string; version?: string };
}
interface Data { items: Gateway[]; selected: string | null; labels: Record<string, string>; direct_configured: boolean }

const METHODS = [
  { title: 'Direct LAN', text: 'A1 Studio talks to the printer itself. Everything works.', hint: '' },
  { title: 'Raspberry Pi / Linux gateway', text: 'Full features from any Linux box next to the printer.', hint: 'bash gateway/linux/install.sh' },
  { title: 'Android Termux gateway', text: 'Uses a phone you already own.', hint: 'bash gateway/termux/install.sh' },
  { title: 'ESP32-S3 gateway', text: 'Cheapest: telemetry and basic controls only. No files or camera.', hint: 'see gateway/esp32/README.md' },
];

function level(capabilities: Capabilities) {
  const entries = Object.values(capabilities);
  const available = entries.filter((c) => c.available).length;
  return available === entries.length ? 'Full control' : available === 0 ? 'Nothing available'
    : capabilities.file_upload?.available ? 'Most features' : 'Telemetry and supported basic controls';
}

function GatewayCard({ gateway, others, labels, reload }: { gateway: Gateway; others: Gateway[]; labels: Data['labels']; reload: () => void }) {
  const { act, confirm, toast } = useStore();
  const [name, setName] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[] | null>(null);
  const run = async (path: string, method = 'POST', body: Record<string, unknown> = {}, success?: string) => {
    await act(path, body, { method, success });
    reload();
  };
  const test = async () => {
    try {
      const r = await api<{ round_trip_ms: number; printer: { connected: boolean } }>('POST', `/gateways/${gateway.id}/test`);
      toast(`Gateway answered in ${r.round_trip_ms} ms; printer ${r.printer.connected ? 'connected' : 'not connected'}`, 'success');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const fallback = gateway.selected && !gateway.online ? others.find((g) => g.online) : undefined;
  return (
    <Card title={gateway.name} actions={<>
      <span className={`chip ${gateway.online ? '!border-green-500' : '!border-red-500'}`}>{gateway.online ? 'Online' : 'Offline'}</span>
      {gateway.selected && <span className="chip !border-accent font-semibold">In use</span>}
      {gateway.simulated && <span className="chip !border-amber-500">Simulated printer</span>}
    </>}>
      {fallback && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-amber-600 dark:text-amber-400">
          This gateway is offline. {fallback.name} is online.
          <button className="btn" onClick={() => run(`/gateways/${fallback.id}/select`)}>Switch to {fallback.name}</button>
        </div>
      )}
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 text-sm">
        <dt className="text-muted">Hardware</dt><dd>{value(gateway.info.hardware_type)} · {value(gateway.info.hardware_model)}</dd>
        <dt className="text-muted">System</dt><dd>{value(gateway.info.os)}</dd>
        <dt className="text-muted">Version</dt><dd>{value(gateway.info.version)}</dd>
        <dt className="text-muted">Address</dt><dd>{value(gateway.address)}</dd>
        <dt className="text-muted">Last heartbeat</dt><dd>{when(gateway.heartbeat)}</dd>
        <dt className="text-muted">Uptime</dt><dd>{duration(gateway.uptime)}</dd>
        <dt className="text-muted">Printer</dt><dd>{!gateway.online ? 'Unknown' : gateway.printer?.connected ? `Connected (${gateway.printer.serial ?? ''})` : gateway.printer?.error ?? 'Not connected'}</dd>
        <dt className="text-muted">Features</dt><dd>{gateway.online ? level(gateway.capabilities) : 'Unknown while offline'}</dd>
      </dl>
      {gateway.online && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer">Capabilities</summary>
          <ul className="mt-1">
            {Object.entries(gateway.capabilities).map(([key, c]) => (
              <li key={key} className={c.available ? '' : 'text-muted'}>{c.available ? '✓' : '✕'} {labels[key]}{c.reason && ` — ${c.reason}`}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!gateway.selected && <button className="btn-primary" onClick={() => run(`/gateways/${gateway.id}/select`, 'POST', {}, 'Switched')}>Use this gateway</button>}
        <button className="btn" disabled={!gateway.online} onClick={test}>Test</button>
        <button className="btn" disabled={!gateway.online} onClick={async () => {
          try { setLogs((await api<{ lines: string[] }>('GET', `/gateways/${gateway.id}/logs`)).lines); }
          catch (e) { toast((e as Error).message, 'error'); }
        }}>Logs</button>
        <button className="btn" disabled={!gateway.online} onClick={() => run(`/gateways/${gateway.id}/disconnect`, 'POST', {}, 'Dropped; it will reconnect')}>Reconnect</button>
        <button className="btn" onClick={() => setName(gateway.name)}>Rename</button>
        <button className="btn-danger" onClick={async () => { if (await confirm(`Remove ${gateway.name}? Its access is revoked immediately.`)) run(`/gateways/${gateway.id}`, 'DELETE'); }}>Remove</button>
      </div>
      {name !== null && (
        <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); await run(`/gateways/${gateway.id}`, 'PATCH', { name }); setName(null); }}>
          <input className="field flex-1" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary">Save</button>
        </form>
      )}
      {logs && <pre className="mt-2 max-h-56 overflow-auto text-xs">{logs.join('\n') || 'No log lines.'}</pre>}
    </Card>
  );
}

export default function Connectivity() {
  const { live, act } = useStore();
  const { data, reload } = useData<Data>('/gateways', 4000);
  const [code, setCode] = useState<string | null>(null);
  const status = live.status;
  return (
    <Page title="Printer Connectivity">
      <Card title="Current connection">
        {status?.configured ? (
          <p className="text-sm">
            Connected through <b>{status.via.name}</b>
            {status.via.type === 'gateway' && <> · gateway {status.via.online ? 'online' : 'offline'}</>}
            {' '}· printer {status.connected ? 'connected' : 'not connected'}
            {status.connected && <> · {level(status.capabilities)}</>}
          </p>
        ) : <p className="text-sm">No printer configured yet.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {data?.selected && <button className="btn" onClick={async () => { await act('/gateways/direct', {}, { success: 'Using direct LAN' }); reload(); }}>Switch to direct LAN</button>}
          <Link className="btn" to="/settings">{data?.direct_configured ? 'Direct LAN settings' : 'Set up direct LAN'}</Link>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2">
        {METHODS.map((m) => (
          <div key={m.title} className="card text-sm">
            <div className="font-semibold">{m.title}</div><p className="text-muted">{m.text}</p>
            {m.hint && <code className="text-xs">{m.hint}</code>}
          </div>
        ))}
      </div>
      <Card title="Add a gateway" actions={<button className="btn-primary" onClick={async () => setCode((await api<{ code: string }>('POST', '/gateways/pairing-code')).code)}>Create pairing code</button>}>
        {code ? (
          <div className="text-sm">
            <p>Code (valid 10 minutes, single use): <b className="font-mono text-lg">{code}</b></p>
            <p className="mt-1">On the gateway run <code>a1gateway setup</code> and give it this address: <code>{location.origin}</code></p>
            {['localhost', '127.0.0.1'].includes(location.hostname) && <p className="text-amber-600 dark:text-amber-400">Another device cannot use “localhost”: start A1 Studio with --lan and use this computer's network IP.</p>}
          </div>
        ) : <p className="text-sm text-muted">Gateways connect out to A1 Studio, so nothing needs to be opened on them. They appear below once paired.</p>}
      </Card>
      {data && !data.items.length && <Empty>No gateways paired.</Empty>}
      {data?.items.map((g) => <GatewayCard key={g.id} gateway={g} labels={data.labels} reload={reload} others={data.items.filter((o) => o.id !== g.id)} />)}
    </Page>
  );
}
