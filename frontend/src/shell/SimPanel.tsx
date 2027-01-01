import { useState } from 'react';
import { api } from '../lib/api';
import { Cable, Fan, Footprints, Layers, ShieldAlert, Thermometer, CableCar, Check, CheckCheck, CircleSlash, ListChecks, MemoryStick, Repeat, Wifi, CirclePlay, Eraser, FastForward, PlugZap, Power, PowerOff, RadioTower, ServerCrash, Unplug, X, XOctagon, type LucideIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import { Segmented } from '../components/ui';

interface Sim { active: boolean; online?: boolean; powered?: boolean; gateway_down?: boolean; speed?: number; state?: string; can_resume_on_screen?: boolean; realistic?: boolean; random_faults?: boolean }

/** Scenario controls for the built-in simulator. The server refuses them on any other connection. */
export function SimPanel({ close }: { close: () => void }) {
  const { act, live, toast } = useStore();
  const { data, reload } = useData<Sim>('/sim', 2000);
  const [test, setTest] = useState<{ name: string; ok: boolean; detail: string }[] | 'running' | null>(null);
  const selfTest = async () => {
    setTest('running');
    try { setTest((await api<{ results: { name: string; ok: boolean; detail: string }[] }>('POST', '/sim/selftest')).results); }
    catch (e) { toast((e as Error).message, 'error'); setTest(null); }
  };
  const run = async (path: string, body: Record<string, unknown> = {}, success?: string) => { await act(path, body, { success }); reload(); };
  const state = data?.state ?? '';
  const printing = state === 'RUNNING' || state === 'PAUSE' || state === 'PREPARE';
  const action = (name: string, label: string, Icon: LucideIcon, enabled: boolean, hint: string) => (
    <button className="btn !h-auto justify-start !whitespace-normal py-2 text-left" disabled={!enabled} onClick={() => run('/sim/action', { action: name })}>
      <Icon size={15} className="shrink-0 text-muted" aria-hidden />
      <span><span className="block">{label}</span><span className="block text-[11px] font-normal text-muted">{hint}</span></span>
    </button>
  );
  const group = (title: string, children: React.ReactNode) => (
    <section><h3 className="label mb-1.5">{title}</h3><div className="grid grid-cols-2 gap-1.5">{children}</div></section>
  );
  return (
    <aside className="drawer-enter fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-line bg-panel" style={{ boxShadow: 'var(--shadow-pop)' }} aria-label="Simulator">
      <header className="flex h-14 items-center justify-between border-b border-line px-4">
        <div><h2 className="text-sm font-semibold">Simulator</h2><p className="text-xs text-muted">Nothing here reaches a real printer.</p></div>
        <button className="btn-ghost btn-icon" aria-label="Close simulator" onClick={close}><X size={16} /></button>
      </header>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {data && !data.active ? <p className="text-[13px] text-muted">The simulator is not the current connection.</p> : (
          <>
            <div className="tile flex items-center justify-between text-[13px]">
              <span>Printer: <b>{!data?.powered ? 'Powered off' : !data.online ? 'Unreachable' : state}</b></span>
              <span className="text-muted">{live.status?.telemetry.progress ?? 0}%</span>
            </div>
            <section>
              <h3 className="label mb-1.5">Print</h3>
              <button className="btn-primary w-full" disabled={!data?.online || printing} onClick={() => run('/sim/print', {}, 'Simulated print started')}><CirclePlay size={15} aria-hidden />Start the sample print</button>
              <div className="mt-2 flex items-center justify-between gap-2 text-[13px]">
                <span className="flex items-center gap-1.5 text-muted"><FastForward size={14} aria-hidden />Time speed</span>
                <Segmented label="Simulation speed" value={data?.speed ?? 60} options={[[1, '1×'], [10, '10×'], [60, '60×'], [600, '600×']]} onChange={(speed) => run('/sim/speed', { speed })} />
              </div>
              <p className="mt-1 text-xs text-muted">Pause, resume and stop with the normal controls.</p>
            </section>
            <section>
              <h3 className="label mb-1.5">Behaviour</h3>
              <Segmented label="Behaviour" value={data?.realistic ? 'real' : 'quick'} options={[['quick', 'Quick'], ['real', 'Like a real A1']]}
                onChange={(v) => run('/sim/options', { realistic: v === 'real', random_faults: !!data?.random_faults })} />
              <p className="mt-1 text-xs text-muted">{data?.realistic
                ? 'Heating and cooling take minutes, a print homes and levels first, filament changes take time and spools run down. Use 1× for real timings.'
                : 'Fast heating and instant filament changes, for trying buttons.'}</p>
              <label className="mt-2 flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={!!data?.random_faults} onChange={(e) => run('/sim/options', { realistic: !!data?.realistic, random_faults: e.target.checked })} />
                Random problems while printing
              </label>
            </section>
            {group('Problems during a print', <>
              {action('filament_runout', 'Filament runs out', Unplug, state === 'RUNNING', 'Pauses the print')}
              {action('nozzle_clog', 'Nozzle clog', XOctagon, state === 'RUNNING', 'Hardware fault')}
              {action('fail', 'Print fails', ServerCrash, printing, 'Ends as failed')}
              {action('finish', 'Finish now', CheckCheck, state === 'RUNNING' || state === 'PAUSE', 'Jump to 100%')}
              {action('clear_errors', 'Clear errors', Eraser, !!data?.online, 'As on the screen')}
            </>)}
            {group('More faults (pause the print)', <>
              {action('first_layer', 'First layer error', Layers, state === 'RUNNING', 'Poor first layer')}
              {action('skipped_step', 'Skipped step', Footprints, state === 'RUNNING', 'Axis lost position')}
              {action('heat_fault', 'Nozzle heat fault', Thermometer, state === 'RUNNING', 'Never auto-resumed')}
              {action('bed_fault', 'Bed heat fault', Thermometer, state === 'RUNNING', 'Never auto-resumed')}
              {action('fan_low', 'Hotend fan slow', Fan, state === 'RUNNING', 'Overheat risk')}
              {action('ams_lost', 'AMS disconnects', Cable, state === 'RUNNING', 'Lost connection')}
              {action('cover_fell', 'Toolhead cover falls', ShieldAlert, state === 'RUNNING', 'Never auto-resumed')}
            </>)}
            {group('Printer conditions', <>
              {action('swap_spools', 'Swap spools', Repeat, !!data?.online && !printing, 'Colours move round')}
              {action('empty_slot', 'Empty slot 4', CircleSlash, !!data?.online && !printing, 'Spool removed')}
              {action('weak_wifi', 'Weak Wi-Fi', Wifi, !!data?.online, 'Signal drops')}
              {action('remove_sd', 'SD card out / in', MemoryStick, !!data?.online, 'Toggles the card')}
            </>)}
            {group('Connection', <>
              {action('disconnect', 'Network drops', Unplug, !!data?.online, 'Print keeps running')}
              {action('reconnect', 'Network returns', PlugZap, !!data?.powered && !data.online && !data.gateway_down, 'Reconnect')}
              {action('gateway_drop', 'Gateway goes offline', RadioTower, !!data?.online, 'Simulated gateway')}
              {action('gateway_restore', 'Gateway returns', CableCar, !!data?.gateway_down, 'Back online')}
            </>)}
            {group('Power', <>
              {action('power_cut', 'Power cut', PowerOff, !!data?.powered, 'Loses the job')}
              {action('restore_power', 'Power returns', Power, data?.powered === false, 'Boots idle')}
              {action('resume_on_screen', 'Resume on printer screen', CirclePlay, !!data?.can_resume_on_screen, 'After a power cut')}
            </>)}
            <section>
              <h3 className="label mb-1.5">Test everything</h3>
              <button className="btn w-full" disabled={test === 'running'} onClick={selfTest}><ListChecks size={14} aria-hidden />{test === 'running' ? 'Testing…' : 'Run every control once'}</button>
              <p className="mt-1 text-xs text-muted">Uses a private virtual printer. It checks this app, not your A1.</p>
              {Array.isArray(test) && (
                <div className="mt-2 text-[13px]">
                  <p className={`font-semibold ${test.every((r) => r.ok) ? 'text-good' : 'text-critical'}`}>{test.filter((r) => r.ok).length} of {test.length} passed</p>
                  <ul className="mt-1 space-y-0.5">
                    {test.map((r) => <li key={r.name} className="flex gap-1.5">{r.ok ? <Check size={14} className="shrink-0 text-good" aria-label="passed" /> : <X size={14} className="shrink-0 text-critical" aria-label="failed" />}<span>{r.name}{!r.ok && <span className="block text-xs text-muted">{r.detail}</span>}</span></li>)}
                  </ul>
                </div>
              )}
            </section>
            <p className="text-xs text-muted">Watch Recovery while you try these. It is an imitation: its timings and faults are chosen to be plausible and prove nothing about your A1.</p>
          </>
        )}
      </div>
    </aside>
  );
}
