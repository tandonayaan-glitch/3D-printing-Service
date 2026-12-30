import { FormEvent, useState } from 'react';
import { NumberControl } from '../components/NumberControl';
import { Card, Empty, Page, Progress, Unavailable, useCan } from '../components/ui';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Spool { id: number; name: string; material: string; color: string; total_g: number; used_g: number; cost: number | null; active: number; notes: string }
const blank = { name: '', material: 'PLA', color: '#2ba84a', total_g: '1000' };

export default function Filament() {
  const { live, act } = useStore();
  const t = live.status?.telemetry;
  const spools = useData<Spool[]>('/spools');
  const [length, setLength] = useState('10');
  const [speed, setSpeed] = useState('180');
  const [temperature, setTemperature] = useState('220');
  const [form, setForm] = useState(blank);
  const hot = (t?.nozzle_temp ?? 0) >= 170 && (t?.nozzle_target ?? 0) >= 170;
  const can = useCan();
  const off = !live.status?.connected || t?.gcode_state === 'RUNNING' || t?.gcode_state === 'PREPARE';
  const move = (distance: number) =>
    act('/filament/extrude', { distance, feed: Number(speed) }, { success: 'Sent', idempotent: true });
  const change = (load: boolean, tray_id: number) =>
    act('/filament/change', { load, tray_id, temperature: Number(temperature) }, { success: 'Started on printer', idempotent: true });

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await act('/spools', { ...form, total_g: Number(form.total_g) })) { setForm(blank); spools.reload(); }
  };

  return (
    <Page title="Extruder & Filament">
      <Unavailable names={['extruder', 'filament_change', 'temperature_control']} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <NumberControl label="Nozzle temperature" unit="°C" min={0} max={300} actual={t?.nozzle_temp} target={t?.nozzle_target}
            presets={[0, 200, 220, 240, 260]} presetKind="nozzle" disabled={off || !can('temperature_control')}
            onApply={(v) => act('/control/nozzle', { value: v }, { success: 'Accepted', idempotent: true })} />
        </Card>
        <Card title="Extrude / retract">
          {!hot && <p className="mb-2 text-sm text-amber-600 dark:text-amber-400">Cold extrusion protection: heat the nozzle to at least 170 °C first.</p>}
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <label>Length <input className="field w-20 text-right" inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} /> mm</label>
            <label>Speed <input className="field w-20 text-right" inputMode="numeric" value={speed} onChange={(e) => setSpeed(e.target.value)} /> mm/min</label>
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {[1, 5, 10, 15.5, 25, 50].map((v) => <button key={v} className="chip" onClick={() => setLength(String(v))}>{v} mm</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={off || !hot || !can('extruder')} onClick={() => move(Number(length))}>Extrude</button>
            <button className="btn" disabled={off || !hot || !can('extruder')} onClick={() => move(-Number(length))}>Retract</button>
            <button className="btn" disabled={off || !hot || !can('extruder')} onClick={() => move(50)}>Purge 50 mm</button>
          </div>
        </Card>
        <Card title="Load / unload" className="lg:col-span-2">
          <label className="text-sm">Temperature <input className="field w-20 text-right" inputMode="numeric" value={temperature} onChange={(e) => setTemperature(e.target.value)} /> °C</label>
          <ul className="mt-3 space-y-2">
            {t?.trays.map((tray) => (
              <li key={tray.id} className="flex flex-wrap items-center gap-2 text-sm">
                <i className="h-4 w-4 rounded-full border border-line" style={{ background: tray.color ?? 'transparent' }} />
                <span className="font-medium">{tray.label}</span>
                <span className="text-muted">{tray.material ?? 'material not set'}{t.active_tray === tray.id ? ' · loaded' : ''}</span>
                <button className="btn ml-auto" disabled={off || !can('filament_change')} onClick={() => change(true, tray.id)}>Load</button>
              </li>
            ))}
          </ul>
          <button className="btn mt-3" disabled={off || !can('filament_change')} onClick={() => change(false, t?.active_tray ?? 254)}>Unload current filament</button>
          <p className="mt-2 text-xs text-muted">Load and unload use the printer's own routine and are not yet verified on real hardware.</p>
        </Card>
      </div>
      <Card title="Spool inventory">
        {spools.data?.length ? (
          <ul className="mb-4 space-y-3">
            {spools.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
                <i className="h-4 w-4 rounded-full" style={{ background: s.color }} />
                <span className="font-medium">{s.name}</span><span className="text-muted">{s.material}</span>
                <span className="ml-auto tabular-nums">{Math.max(0, s.total_g - s.used_g).toFixed(0)} g left of {s.total_g}</span>
                <button className={s.active ? 'btn-primary' : 'btn'} onClick={async () => { await act(`/spools/${s.id}/activate`); spools.reload(); }}>{s.active ? 'In use' : 'Use'}</button>
                <button className="btn-danger" onClick={async () => { await act(`/spools/${s.id}`, {}, { method: 'DELETE' }); spools.reload(); }}>Delete</button>
                <div className="w-full"><Progress percent={100 - (100 * s.used_g) / s.total_g} /></div>
              </li>
            ))}
          </ul>
        ) : <Empty>No spools recorded. The spool marked “in use” is debited after each successful real print.</Empty>}
        <form onSubmit={add} className="flex flex-wrap items-end gap-2 text-sm">
          <label>Name<input className="field block" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Material<input className="field block w-24" required value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} /></label>
          <label>Colour<input type="color" className="field block h-9 w-14" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></label>
          <label>Weight (g)<input className="field block w-24" inputMode="decimal" value={form.total_g} onChange={(e) => setForm({ ...form, total_g: e.target.value })} /></label>
          <button className="btn-primary">Add spool</button>
        </form>
      </Card>
    </Page>
  );
}
