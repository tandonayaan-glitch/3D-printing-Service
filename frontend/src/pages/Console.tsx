import { ArrowDownLeft, ArrowUpRight, Lock, RefreshCw, Send } from 'lucide-react';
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
              <summary className="cursor-pointer truncate">{m.dir === 'out' ? <ArrowUpRight size={11} className="mr-1 inline text-accent" aria-label="sent" /> : <ArrowDownLeft size={11} className="mr-1 inline text-good" aria-label="received" />}{new Date(m.ts * 1000).toLocaleTimeString()} {JSON.stringify(m.payload).slice(0, 90)}</summary>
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
    <Page title="Advanced Console" description="Allowlisted G-code and the raw printer messages." actions={enabled && <>
      <button className="btn" onClick={() => act('/console/refresh', {}, { success: 'Full status requested' })}><RefreshCw size={14} aria-hidden />Request full status</button>
      <button className="btn" onClick={() => toggle(false)}>Disable console</button>
    </>}>
      {!enabled ? (
        <Card>
          <div className="mx-auto max-w-sm py-4 text-center">
            <span className="mx-auto grid h-10 w-10 place-items-center rounded-lg border border-line bg-panel-2"><Lock size={18} aria-hidden /></span>
            <h2 className="mt-3 font-semibold">The console is locked</h2>
            <p className="mt-1 text-[13px] text-muted">Raw commands can damage the printer. Enter your password to enable it.</p>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void toggle(true); }}>
              <input className="field min-w-0 flex-1" type="password" autoComplete="current-password" aria-label="Password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button className="btn-danger">Enable</button>
            </form>
          </div>
        </Card>
      ) : (
        <>
          <Card title="Send G-code">
            <form onSubmit={send}>
              <textarea className="field h-28 w-full !border-zinc-800 !bg-[#0c0c10] font-mono !text-zinc-100" spellCheck={false} value={gcode} onChange={(e) => check(e.target.value)} aria-label="G-code" placeholder="M400" />
              <div className="mt-1 font-mono text-xs">
                {verdict?.lines.map((l, i) => (
                  <div key={i} className={l.risk === 'blocked' ? 'text-critical' : l.risk === 'safe' ? 'text-muted' : 'text-warning'}>{l.line}: {l.risk} — {l.note}</div>
                ))}
              </div>
              <button className="btn-primary mt-2" disabled={!verdict || verdict.risk === 'blocked'}><Send size={14} aria-hidden />Send</button>
              <p className="mt-2 text-xs text-muted">Only allowlisted commands can be sent. Endstop, coordinate-reset, cold-extrusion, motor-current, flash and firmware commands are always blocked.</p>
            </form>
          </Card>
          <Feed />
        </>
      )}
      <Card title="Command history">
        {commands.data?.length ? (
          <div className="divide-rows max-h-96 overflow-auto text-[13px]">
            {commands.data.map((c) => (
              <details key={c.id} className="py-1.5">
                <summary className="cursor-pointer">{c.action} · <span className={c.status === 'rejected' ? 'text-critical' : 'text-muted'}>{c.status}</span> · <span className="text-muted">{when(c.ts)}</span></summary>
                {c.detail && <p className="text-xs">{c.detail}</p>}
                <pre className="whitespace-pre-wrap break-all font-mono text-xs">{c.payload}</pre>
              </details>
            ))}
          </div>
        ) : <Empty>Nothing sent yet.</Empty>}
      </Card>
    </Page>
  );
}
