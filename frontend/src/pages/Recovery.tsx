import { CircleAlert, CircleCheck, PauseCircle, Printer, ShieldCheck, ShieldQuestion, Unplug, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, Empty, Page, Skeleton, Stat, Switch, type Tone } from '../components/ui';
import { jobName, value, when } from '../lib/format';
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
  printer_offline: 'Lost contact with the printer', gateway_offline: 'Gateway offline', reconnected: 'Connection re-established',
  backend_restart: 'A1 Studio restarted', power: 'Power protection reported',
};
const words = (state: string) => state.charAt(0) + state.slice(1).toLowerCase().replaceAll('_', ' ');

const LOOK: Record<string, [Tone, LucideIcon, string]> = {
  IDLE: ['neutral', ShieldCheck, 'Nothing is being tracked. Interruptions are watched for while a print runs.'],
  PRINTING: ['good', Printer, 'The print is running and being watched.'],
  RECOVERED: ['good', CircleCheck, 'Monitoring is restored.'],
  PAUSED: ['warning', PauseCircle, 'The print is paused.'],
  PRINTER_OFFLINE: ['warning', Unplug, 'The printer cannot be reached. It may still be printing.'],
  RECONNECTING: ['warning', Unplug, 'Trying to reach the printer again.'],
  WAITING_FOR_CONFIRMATION: ['warning', ShieldQuestion, 'Waiting for you. Look at the printer before doing anything.'],
  RECOVERY_AVAILABLE: ['accent', ShieldQuestion, 'An approved pause is about to be resumed.'],
  HARDWARE_ERROR: ['critical', CircleAlert, 'A hardware fault. It will never be resumed automatically.'],
  UNRECOVERABLE: ['critical', CircleAlert, 'This print cannot be recovered.'],
  RECOVERY_FAILED: ['critical', CircleAlert, 'The print did not survive the interruption.'],
};
const TONE_TEXT: Record<Tone, string> = { neutral: 'text-muted', accent: 'text-accent', good: 'text-good', warning: 'text-warning', critical: 'text-critical' };

function SettingsForm({ saved, reload }: { saved: Settings; reload: () => void }) {
  const { act } = useStore();
  const [form, setForm] = useState({ ...saved, approved_codes: saved.approved_codes.join(', '), max_attempts: String(saved.max_attempts), retry_delay_s: String(saved.retry_delay_s), recovery_window_min: String(saved.recovery_window_min) });
  const number = (key: 'max_attempts' | 'retry_delay_s' | 'recovery_window_min', label: string) => (
    <label className="flex items-center justify-between gap-3 py-1">{label}<input className="field w-20 text-right" inputMode="numeric" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>
  );
  return (
    <form className="text-[13px]" onSubmit={async (e) => {
      e.preventDefault();
      await act('/recovery/settings', {
        ...form, approved_codes: form.approved_codes.split(/[\s,]+/).filter(Boolean),
        max_attempts: Number(form.max_attempts), retry_delay_s: Number(form.retry_delay_s), recovery_window_min: Number(form.recovery_window_min),
      }, { method: 'PUT', success: 'Saved' });
      reload();
    }}>
      <Switch label="Reconnect automatically" checked={form.auto_reconnect} onChange={(v) => setForm({ ...form, auto_reconnect: v })} />
      <Switch label="Recovery notifications" checked={form.notify} onChange={(v) => setForm({ ...form, notify: v })} />
      <Switch label="Resume approved pauses automatically" description="Only for error codes listed below" checked={form.auto_resume} onChange={(v) => setForm({ ...form, auto_resume: v })} />
      <label className="mt-2 block">Approved error codes
        <input className="field mt-1 w-full" placeholder="empty: nothing is resumed automatically" value={form.approved_codes} onChange={(e) => setForm({ ...form, approved_codes: e.target.value })} />
      </label>
      <p className="mb-2 mt-1 text-xs text-muted">No pause code has been verified as safe on an A1. Add one only after you have seen what it means on your printer. Hardware faults, clogs, filament runout and pauses you or the file asked for are never resumed automatically.</p>
      {number('max_attempts', 'Maximum attempts per print (0–5)')}
      {number('retry_delay_s', 'Delay before resuming (seconds)')}
      {number('recovery_window_min', 'Give up on an interrupted print after (minutes)')}
      <button className="btn-primary mt-2">Save settings</button>
    </form>
  );
}

export default function Recovery() {
  const { live, act } = useStore();
  const { data, reload } = useData<Data>('/recovery', 2000);
  if (!data) return <Page title="Smart Recovery"><Skeleton className="h-40" /></Page>;
  const s = data.session;
  const run = async (path: string) => { await act(path, {}, { success: 'Done' }); void reload(); };
  const paused = live.status?.telemetry.gcode_state === 'PAUSE';
  const [tone, Icon, explanation] = LOOK[data.state] ?? ['accent', ShieldQuestion, 'Working out what happened.'] as const;
  return (
    <Page title="Smart Recovery" description="Notices interruptions and helps the printer's own recovery. It never restarts or rebuilds a print.">
      <Card>
        <div className="flex flex-wrap items-center gap-4" aria-live="polite">
          <span className={`grid h-14 w-14 place-items-center rounded-full bg-panel-2 ${TONE_TEXT[tone]}`}><Icon size={28} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold tracking-tight">{words(data.state)}</h2>
            <p className="text-[13px] text-muted">{data.active && data.events[0] && data.state !== 'PRINTING' ? data.events[0].message : explanation}</p>
          </div>
          {data.active && (
            <div className="flex flex-wrap gap-2">
              {paused && <button className="btn-primary" onClick={() => run('/recovery/resume')}>Resume after checking</button>}
              {!live.status?.telemetry.busy && <button className="btn-danger" onClick={() => run('/recovery/abandon')}>Mark print as lost</button>}
            </div>
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Print job" value={<span className="block truncate text-sm">{s?.record ? jobName(s.record.name) : '—'}</span>} sub={data.active ? 'being tracked' : s?.result ? `ended: ${s.result}` : undefined} />
          <Stat label="Last known progress" value={value(s?.last.progress, '%')} sub={s?.last.layer !== undefined ? `layer ${s.last.layer} of ${s.last.total_layers ?? '—'}` : undefined} />
          <Stat label="Printer now" value={<span className="text-sm">{live.status?.connected ? live.status.telemetry.gcode_state ?? '—' : 'Offline'}</span>} />
          <Stat label="Last interruption" value={<span className="text-sm">{s?.interruption ? KINDS[s.interruption] ?? s.interruption : 'None'}</span>} sub={s?.interrupted_at ? when(s.interrupted_at) : undefined} />
          <Stat label="Resume attempts" value={s?.attempts ?? 0} sub={data.resume_in !== null ? `next in ${data.resume_in} s` : undefined} />
          <Stat label="Last targets" value={<span className="text-sm">nozzle {value(s?.last.nozzle_target, '°')} · bed {value(s?.last.bed_target, '°')}</span>} sub={s?.last.at ? `seen ${when(s.last.at)}` : undefined} />
        </div>
        <p className="mt-3 text-xs text-muted">The last known percentage is a record, not a resume point. Power-loss recovery is done by the printer and needs your answer on its screen.</p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Timeline">
          {data.events.length ? (
            <ol className="max-h-[28rem] overflow-y-auto">
              {data.events.map((e, i) => {
                const [t] = LOOK[e.state] ?? ['accent'];
                return (
                  <li key={e.id} className="relative flex gap-3 pb-3 text-[13px]">
                    {i < data.events.length - 1 && <span className="absolute left-[3px] top-3 h-full w-px bg-line" />}
                    <i className={`relative mt-1.5 h-2 w-2 shrink-0 rounded-full bg-current ${TONE_TEXT[t]}`} />
                    <span><span className="flex flex-wrap items-center gap-2"><Badge tone={t}>{words(e.state)}</Badge><span className="text-xs text-muted">{when(e.ts)}</span></span>{e.message}</span>
                  </li>
                );
              })}
            </ol>
          ) : <Empty icon={ShieldCheck} title="No interruptions recorded">With the simulator running, open Scenarios to try one.</Empty>}
        </Card>
        <Card title="Settings"><SettingsForm saved={data.settings} reload={reload} /></Card>
      </div>
    </Page>
  );
}
