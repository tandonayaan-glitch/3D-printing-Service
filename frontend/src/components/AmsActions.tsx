import { CheckCheck, RotateCw, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { useCan } from './ui';

/** Controls for the AMS lite itself. The printer does not report these settings back. */
export function AmsActions() {
  const { live, act } = useStore();
  const can = useCan();
  const t = live.status?.telemetry;
  const running = t?.gcode_state === 'RUNNING' || t?.gcode_state === 'PREPARE';
  const [read, setRead] = useState({ on_insert: true, on_startup: true, remaining: false });
  const send = (path: string, body: Record<string, unknown>) => act(path, body, { success: 'Accepted by printer', idempotent: true });
  const options = !can('print_options');
  return (
    <div className="mt-3 grid gap-4 border-t border-line pt-3 text-[13px] md:grid-cols-3">
      <section>
        <h3 className="label mb-1.5">During a filament change</h3>
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!can('filament_change') || running} onClick={() => send('/filament/ams-action', { action: 'resume' })}><RotateCw size={14} aria-hidden />Retry</button>
          <button className="btn" disabled={!can('filament_change') || running} onClick={() => send('/filament/ams-action', { action: 'done' })}><CheckCheck size={14} aria-hidden />Filament is loaded</button>
        </div>
        <h3 className="label mb-1.5 mt-3">Re-read a slot's tag</h3>
        <div className="flex flex-wrap gap-1.5">
          {t?.trays.filter((x) => x.id !== 254).map((x) => (
            <button key={x.id} className="btn" disabled={!can('filament_change') || running} onClick={() => send('/filament/read-tag', { tray_id: x.id })}><ScanLine size={14} aria-hidden />{(x.id % 4) + 1}</button>
          ))}
        </div>
      </section>
      <section>
        <h3 className="label mb-1.5">Printer features</h3>
        {([['auto_switch_filament', 'Auto refill from a matching spool'], ['air_print_detect', 'Detect printing with no filament']] as const).map(([name, label]) => (
          <div key={name} className="mb-2 flex items-center gap-2">
            <span className="min-w-0 flex-1">{label}</span>
            <button className="btn" disabled={options} aria-label={`Enable ${label}`} onClick={() => send('/control/option', { name, enabled: true })}>On</button>
            <button className="btn" disabled={options} aria-label={`Disable ${label}`} onClick={() => send('/control/option', { name, enabled: false })}>Off</button>
          </div>
        ))}
      </section>
      <section>
        <h3 className="label mb-1.5">Read spool tags</h3>
        {([['on_insert', 'When a spool is inserted'], ['on_startup', 'When the printer starts'], ['remaining', 'Estimate remaining filament']] as const).map(([key, label]) => (
          <label key={key} className="mb-1 flex items-center gap-2"><input type="checkbox" checked={read[key]} onChange={(e) => setRead({ ...read, [key]: e.target.checked })} />{label}</label>
        ))}
        <button className="btn mt-1" disabled={options} onClick={() => send('/filament/ams-settings', read)}>Apply to printer</button>
      </section>
    </div>
  );
}
