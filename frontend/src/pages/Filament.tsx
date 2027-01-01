import { ArrowDownToLine, ArrowUpFromLine, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { NumberControl } from '../components/NumberControl';
import { PrinterLayout } from '../components/PrinterSide';
import { Badge, Callout, Card, Disconnected, Empty, Page, Progress, Unavailable, useCan } from '../components/ui';
import { NOZZLE_PRESETS } from '../lib/presets';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import { Spool as SpoolArt } from '../studio/Spool';

interface Spool { id: number; name: string; material: string; color: string; total_g: number; used_g: number; cost: number | null; active: number; notes: string }
const blank = { name: '', material: 'PLA', color: '#2ba84a', total_g: '1000' };

export default function Filament() {
  const { live, act, confirm } = useStore();
  const t = live.status?.telemetry;
  const spools = useData<Spool[]>('/spools');
  const [length, setLength] = useState('10');
  const [speed, setSpeed] = useState('180');
  const [temperature, setTemperature] = useState('220');
  const [form, setForm] = useState(blank);
  const hot = (t?.nozzle_temp ?? 0) >= 170 && (t?.nozzle_target ?? 0) >= 170;
  const can = useCan();
  const off = !live.status?.connected || t?.gcode_state === 'RUNNING' || t?.gcode_state === 'PREPARE';
  const move = (distance: number) => act('/filament/extrude', { distance, feed: Number(speed) }, { success: 'Sent', idempotent: true });
  const change = (load: boolean, tray_id: number) => act('/filament/change', { load, tray_id, temperature: Number(temperature) }, { success: 'Started on printer', idempotent: true });

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await act('/spools', { ...form, total_g: Number(form.total_g) })) { setForm(blank); spools.reload(); }
  };

  return (
    <Page title="Extruder & Filament" description="Load, unload, extrude and keep track of spools." actions={<Link className="btn" to="/colour">Set slot colours</Link>}>
      <Disconnected />
      <Unavailable names={['extruder', 'filament_change', 'temperature_control']} />
      <PrinterLayout>
        <Card title="Load and unload" description="Uses the printer's own routine. Not yet verified on real hardware."
          actions={<label className="flex items-center gap-1.5 text-xs text-muted">Temperature <input className="field w-16 text-right" inputMode="numeric" value={temperature} onChange={(e) => setTemperature(e.target.value)} /> °C</label>}>
          <ul className="divide-rows">
            {t?.trays.map((tray) => (
              <li key={tray.id} className="flex flex-wrap items-center gap-3 py-2">
                <SpoolArt color={tray.color} size={36} />
                <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{tray.label}</span><span className="block text-xs text-muted">{tray.material ?? 'material not set'}</span></span>
                {t.active_tray === tray.id && <Badge tone="accent">Loaded</Badge>}
                <button className="btn" disabled={off || !can('filament_change')} onClick={() => change(true, tray.id)}><ArrowDownToLine size={14} aria-hidden />Load</button>
              </li>
            ))}
          </ul>
          {!t?.trays.length && <Empty>No spools reported.</Empty>}
          <button className="btn mt-2" disabled={off || !can('filament_change')} onClick={() => change(false, t?.active_tray ?? 254)}><ArrowUpFromLine size={14} aria-hidden />Unload current filament</button>
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Nozzle temperature">
            <NumberControl label="Nozzle temperature" unit="°C" min={0} max={300} actual={t?.nozzle_temp} target={t?.nozzle_target}
              presets={[...NOZZLE_PRESETS]} presetKind="nozzle" disabled={off || !can('temperature_control')}
              onApply={(v) => act('/control/nozzle', { value: v }, { success: 'Accepted', idempotent: true })} />
          </Card>
          <Card title="Extrude and retract">
            {!hot && <div className="mb-3"><Callout tone="warning">Cold extrusion protection: heat the nozzle to at least 170 °C first.</Callout></div>}
            <div className="mb-2 flex flex-wrap items-center gap-3 text-[13px]">
              <label>Length <input className="field w-20 text-right" inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} /> mm</label>
              <label>Speed <input className="field w-20 text-right" inputMode="numeric" value={speed} onChange={(e) => setSpeed(e.target.value)} /> mm/min</label>
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">{[1, 5, 10, 15.5, 25, 50].map((v) => <button key={v} className="chip" onClick={() => setLength(String(v))}>{v} mm</button>)}</div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={off || !hot || !can('extruder')} onClick={() => move(Number(length))}>Extrude</button>
              <button className="btn" disabled={off || !hot || !can('extruder')} onClick={() => move(-Number(length))}>Retract</button>
              <button className="btn" disabled={off || !hot || !can('extruder')} onClick={() => move(50)}>Purge 50 mm</button>
            </div>
          </Card>
        </div>
        <Card title="Spool inventory" description="The spool marked “in use” is debited after each successful real print.">
          {spools.data?.length ? (
            <ul className="divide-rows mb-3">
              {spools.data.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px]">
                  <SpoolArt color={s.color} size={32} />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{s.name}</span><span className="block text-xs text-muted">{s.material}</span></span>
                  <span className="w-40"><span className="mb-1 block text-right text-xs tabular-nums text-muted">{Math.max(0, s.total_g - s.used_g).toFixed(0)} g left of {s.total_g}</span><Progress label={`${s.name} remaining`} percent={100 - (100 * s.used_g) / s.total_g} /></span>
                  <button className={s.active ? 'btn-primary' : 'btn'} onClick={async () => { await act(`/spools/${s.id}/activate`); spools.reload(); }}>{s.active ? 'In use' : 'Use'}</button>
                  <button className="btn-ghost btn-icon" aria-label={`Delete ${s.name}`} onClick={async () => { if (await confirm(`Delete the spool record “${s.name}”?`)) { await act(`/spools/${s.id}`, {}, { method: 'DELETE' }); spools.reload(); } }}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          ) : <Empty>No spools recorded yet.</Empty>}
          <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-t border-line pt-3 text-xs text-muted">
            <label>Name<input className="field block text-ink" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Material<input className="field block w-24 text-ink" required value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} /></label>
            <label>Colour<input type="color" className="field block w-14" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></label>
            <label>Weight (g)<input className="field block w-24 text-ink" inputMode="decimal" value={form.total_g} onChange={(e) => setForm({ ...form, total_g: e.target.value })} /></label>
            <button className="btn-primary"><Plus size={14} aria-hidden />Add spool</button>
          </form>
        </Card>
      </PrinterLayout>
    </Page>
  );
}
