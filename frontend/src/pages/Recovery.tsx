import { useState } from 'react';
import { Card, Empty, Page, Stat } from '../components/ui';
import { value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Settings {
  auto_reconnect: boolean; auto_resume: boolean; approved_codes: string[]; max_attempts: number;
  retry_delay_s: number; recovery_window_min: number; notify: boolean;
}
interface Data {
  state: string; active: boolean; resume_in: number | null; settings: Settings;
  session: null | {
    attempts: number; result: string | null; interrupted_at: number | null; interruption: string | null;
    last: { progress?: number; layer?: number; total_layers?: number; nozzle_target?: number; bed_target?: number; at?: number };
    record: null | { name: string; state: string };
  };
  events: { id: number; ts: number; state: string; message: string }[];
}

const KINDS: Record<string, string> = {
  printer_offline: 'Lost contact with the printer', gateway_offline: 'Gateway offline',
  backend_restart: 'A1 Studio restarted', power: 'Power protection reported',
};
const words = (state: string) => state.charAt(0) + state.slice(1).toLowerCase().replaceAll('_', ' ');

function SettingsForm({ saved, reload }: { saved: Settings; reload: () => void }) {
  const { act } = useStore();
  const [form, setForm] = useState({ ...saved, approved_codes: saved.approved_codes.join(', '), max_attempts: String(saved.max_attempts), retry_delay_s: String(saved.retry_delay_s), recovery_window_min: String(saved.recovery_window_min) });
  const number = (key: 'max_attempts' | 'retry_delay_s' | 'recovery_window_min', label: string) => (
    <label className="block">{label}<input className="field ml-2 w-24 text-right" inputMode="numeric" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>
  );
  const check = (key: 'auto_reconnect' | 'auto_resume' | 'notify', label: string) => (
    <label className="flex items-center gap-2"><input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />{label}</label>
  );
  return (
    <form className="space-y-2 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      await act('/recovery/settings', {
        ...form, approved_codes: form.approved_codes.split(/[\s,]+/).filter(Boolean),
        max_attempts: Number(form.max_attempts), retry_delay_s: Number(form.retry_delay_s), recovery_window_min: Number(form.recovery_window_min),
      }, { method: 'PUT', success: 'Saved' });
      reload();
    }}>
      {check('auto_reconnect', 'Reconnect automatically')}
      {check('notify', 'Recovery notifications')}
      {check('auto_resume', 'Automatically resume pauses whose error codes I list below')}
      <label className="block">Approved error codes
        <input className="field mt-1 w-full" placeholder="empty: nothing is resumed automatically" value={form.approved_codes} onChange={(e) => setForm({ ...form, approved_codes: e.target.value })} />
      </label>
      <p className="text-xs text-muted">No pause code has been verified as safe on an A1. Add one only after you have seen what it means on your printer. Hardware faults, clogs, filament runout and pauses you or the file asked for are never resumed automatically.</p>
      {number('max_attempts', 'Maximum attempts per print (0–5)')}
      {number('retry_delay_s', 'Delay before resuming (seconds)')}
      {number('recovery_window_min', 'Give up on an interrupted print after (minutes)')}
      <p className="text-xs text-muted">Power-loss recovery itself is done by the printer and always needs your answer on its screen; uncertain cases always ask you.</p>
      <button className="btn-primary">Save settings</button>
    </form>
  );
}

export default function Recovery() {
  const { live, act } = useStore();
  const { data, reload } = useData<Data>('/recovery', 3000);
  if (!data) return <Page title="Smart Recovery"><Empty>Loading…</Empty></Page>;
  const s = data.session;
  const run = async (path: string) => { await act(path, {}, { success: 'Done' }); reload(); };
  const paused = live.status?.telemetry.gcode_state === 'PAUSE';
  return (
    <Page title="Smart Recovery">
      <Card title={words(data.state)}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Print job" value={<span className="text-sm">{s?.record?.name ?? '—'}</span>} sub={data.active ? 'being tracked' : s?.result ? `ended: ${s.result}` : undefined} />
          <Stat label="Last known progress" value={value(s?.last.progress, '%')} sub={s?.last.layer !== undefined ? `layer ${s.last.layer} of ${s.last.total_layers ?? '—'}` : undefined} />
          <Stat label="Printer now" value={live.status?.connected ? live.status.telemetry.gcode_state ?? '—' : 'Offline'} />
          <Stat label="Last interruption" value={<span className="text-sm">{s?.interruption ? KINDS[s.interruption] ?? s.interruption : 'None'}</span>} sub={s?.interrupted_at ? when(s.interrupted_at) : undefined} />
          <Stat label="Resume attempts" value={s?.attempts ?? 0} sub={data.resume_in !== null ? `next in ${data.resume_in} s` : undefined} />
          <Stat label="Last values" value={<span className="text-sm">nozzle {value(s?.last.nozzle_target, '°')} · bed {value(s?.last.bed_target, '°')}</span>} sub={s?.last.at ? `seen ${when(s.last.at)}` : undefined} />
        </div>
        {data.active && (
          <div className="mt-3 flex flex-wrap gap-2">
            {paused && <button className="btn-primary" onClick={() => run('/recovery/resume')}>Resume after checking</button>}
            {!live.status?.telemetry.busy && <button className="btn-danger" onClick={() => run('/recovery/abandon')}>Mark print as lost</button>}
          </div>
        )}
        <p className="mt-3 text-xs text-muted">The last known percentage is a record, not a resume point. A1 Studio never restarts or rebuilds a print.</p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="History">
          {data.events.length ? (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto text-sm">
              {data.events.map((e) => <li key={e.id}><span className="text-xs text-muted">{when(e.ts)} · {words(e.state)}</span><br />{e.message}</li>)}
            </ul>
          ) : <Empty>No interruptions recorded.</Empty>}
        </Card>
        <Card title="Settings"><SettingsForm saved={data.settings} reload={reload} /></Card>
      </div>
    </Page>
  );
}
