import { FormEvent, useState } from 'react';
import { Card, Empty, Page } from '../components/ui';
import { api } from '../lib/api';
import { when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Message { ts: number; dir: string; payload: unknown }
interface Verdict { risk: string; reason: string; lines: { line: string; risk: string; note: string }[] }

function Feed() {
  const { data } = useData<{ messages: Message[]; raw: unknown }>('/console/messages', 2000);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="MQTT traffic">
        <div className="max-h-96 space-y-1 overflow-auto font-mono text-xs">
          {data?.messages.slice().reverse().map((m, i) => (
            <details key={`${m.ts}-${i}`}>
              <summary className="cursor-pointer truncate">{m.dir === 'out' ? '→' : '←'} {new Date(m.ts * 1000).toLocaleTimeString()} {JSON.stringify(m.payload).slice(0, 90)}</summary>
              <pre className="whitespace-pre-wrap break-all">{JSON.stringify(m.payload, null, 2)}</pre>
            </details>
          ))}
        </div>
      </Card>
      <Card title="Merged status JSON"><pre className="max-h-96 overflow-auto text-xs">{JSON.stringify(data?.raw, null, 2)}</pre></Card>
    </div>
  );
}

export default function Console() {
  const { act, toast } = useStore();
  const state = useData<{ enabled: boolean }>('/console/state');
  const commands = useData<{ id: number; ts: number; action: string; status: string; detail: string | null; payload: string }[]>('/console/commands', 4000);
  const [password, setPassword] = useState('');
  const [gcode, setGcode] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const enabled = state.data?.enabled;

  const toggle = async (on: boolean) => {
    await act('/console/state', { enabled: on, password }, { method: 'PUT' });
    setPassword('');
    state.reload();
  };
  const check = async (text: string) => {
    setGcode(text);
    if (!text.trim()) return setVerdict(null);
    try { setVerdict(await api<Verdict>('POST', '/console/classify', { gcode: text })); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    await act('/console/gcode', { gcode }, { success: 'Accepted by printer', idempotent: true });
    commands.reload();
  };

  return (
    <Page title="Advanced Console">
      {!enabled ? (
        <Card title="Disabled">
          <p className="mb-3 text-sm">Raw commands can damage the printer. Enter your password to enable the console.</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); toggle(true); }}>
            <input className="field" type="password" autoComplete="current-password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="btn-danger">Enable</button>
          </form>
        </Card>
      ) : (
        <>
          <Card title="G-code" actions={<><button className="btn" onClick={() => act('/console/refresh', {}, { success: 'Full status requested' })}>Request full status</button><button className="btn" onClick={() => toggle(false)}>Disable console</button></>}>
            <form onSubmit={send}>
              <textarea className="field h-24 w-full font-mono" value={gcode} onChange={(e) => check(e.target.value)} aria-label="G-code" placeholder="M400" />
              {verdict?.lines.map((l, i) => (
                <div key={i} className={`text-xs ${l.risk === 'blocked' ? 'text-red-500' : l.risk === 'safe' ? 'text-muted' : 'text-amber-600 dark:text-amber-400'}`}>{l.line}: {l.risk} — {l.note}</div>
              ))}
              <button className="btn-primary mt-2" disabled={!verdict || verdict.risk === 'blocked'}>Send</button>
              <p className="mt-2 text-xs text-muted">Only allowlisted commands can be sent. Endstop, cold-extrusion, motor-current, flash and firmware commands are always blocked.</p>
            </form>
          </Card>
          <Feed />
        </>
      )}
      <Card title="Command history">
        {commands.data?.length ? (
          <div className="max-h-96 overflow-auto text-sm">
            {commands.data.map((c) => (
              <details key={c.id} className="border-t border-line py-1">
                <summary className="cursor-pointer">{c.action} · <span className={c.status === 'rejected' ? 'text-red-500' : 'text-muted'}>{c.status}</span> · <span className="text-muted">{when(c.ts)}</span></summary>
                {c.detail && <p className="text-xs">{c.detail}</p>}
                <pre className="whitespace-pre-wrap break-all text-xs">{c.payload}</pre>
              </details>
            ))}
          </div>
        ) : <Empty>Nothing sent yet.</Empty>}
      </Card>
    </Page>
  );
}
