import { AlertTriangle, CircleX, ListPlus, Printer } from 'lucide-react';
import { useState } from 'react';
import { duration, value } from '../lib/format';
import { useStore } from '../lib/store';
import type { LibraryFile, Plate } from '../lib/types';
import { matchSlots } from '../studio/match';
import { Thumb } from './Thumb';
import { Badge, useCan } from './ui';

/** One sliced plate with its print options. All checks are repeated by the server. */
export function PlateCard({ file, plate }: { file: LibraryFile; plate: Plate }) {
  const { live, act } = useStore();
  const t = live.status?.telemetry;
  const [options, setOptions] = useState({ bed_levelling: true, flow_cali: false, vibration_cali: false, timelapse: false, accept_warnings: false });
  const [ams, setAms] = useState<boolean | null>(null);
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [copies, setCopies] = useState('1');
  const [forever, setForever] = useState(false);
  const can = useCan();
  const slots = t?.trays.filter((x) => x.id !== 254) ?? [];
  // A plate with several filaments can only print from the AMS.
  const useAms = slots.length > 0 && (ams ?? plate.filaments.length > 1);
  // Start from the slot with the same material and closest colour.
  const mapping: Record<number, number> = { ...matchSlots(plate.filaments, slots), ...chosen };
  const highest = Math.max(1, ...plate.filaments.map((f) => f.id));
  const payload = () => ({
    ...options, use_ams: useAms,
    ams_mapping: useAms ? Array.from({ length: highest }, (_, i) => mapping[i + 1] ?? -1) : [],
  });
  const blocked = plate.errors.length > 0;
  const installed = t?.nozzle_diameter;
  const loaded = new Set(t?.trays.map((x) => x.material?.toUpperCase()));
  const missing = [...new Set(plate.filaments.map((f) => f.material).filter((m): m is string => !!m && !loaded.has(m.toUpperCase())))];

  return (
    <section className="rounded-[22px] border border-line">
      <div className="flex flex-col gap-3 p-3 sm:flex-row">
        <Thumb file={file} plate={plate} className="h-32 w-full shrink-0 sm:w-32" />
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="mr-1 font-semibold">Plate {plate.index}</h3>
            {blocked ? <Badge tone="critical">Cannot print</Badge> : <Badge tone="good">Sliced for A1</Badge>}
            {installed && plate.nozzle_diameter ? <Badge tone={Math.abs(installed - plate.nozzle_diameter) < 0.01 ? 'good' : 'critical'}>{plate.nozzle_diameter} mm nozzle</Badge> : <Badge>{value(plate.nozzle_diameter, ' mm')} nozzle</Badge>}
            {!!live.status?.connected && (missing.length ? <Badge tone="warning">{missing.join(', ')} not loaded</Badge> : <Badge tone="good">Material loaded</Badge>)}
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
            {([['Time', duration(plate.print_seconds)], ['Filament', value(plate.weight_g, ' g')], ['Layers', value(plate.layers)], ['Layer height', value(plate.layer_height, ' mm')]] as const).map(([k, v]) => (
              <div key={k}><dt className="label">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {plate.filaments.map((f) => (
              <span key={f.id} className="chip"><i className="h-2.5 w-2.5 rounded-full border border-line-strong" style={{ background: f.color ?? 'transparent' }} />{f.material ?? '?'}{f.used_g !== null && ` · ${f.used_g} g`}</span>
            ))}
          </div>
          {plate.objects.length > 0 && <div className="mt-1.5 truncate text-xs text-muted">{plate.objects.map((o) => o.name).join(', ')}</div>}
        </div>
      </div>
      {(blocked || plate.warnings.length > 0) && (
        <ul className="space-y-1 border-t border-line px-3 py-2 text-xs">
          {plate.errors.map((e) => <li key={e} className="flex gap-1.5 text-critical"><CircleX size={13} className="mt-0.5 shrink-0" aria-hidden />{e}</li>)}
          {plate.warnings.map((w) => <li key={w} className="flex gap-1.5 text-warning"><AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />{w}</li>)}
        </ul>
      )}
      <div className="border-t border-line p-3 text-[13px]">
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {([['bed_levelling', 'Bed levelling'], ['flow_cali', 'Flow calibration'], ['vibration_cali', 'Vibration calibration'], ['timelapse', 'Timelapse'], ['accept_warnings', 'Queue may accept warnings']] as const).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1.5"><input type="checkbox" checked={options[key]} onChange={(e) => setOptions({ ...options, [key]: e.target.checked })} />{label}</label>
          ))}
          {slots.length > 0 && <label className="flex items-center gap-1.5"><input type="checkbox" checked={useAms} onChange={(e) => setAms(e.target.checked)} />Use AMS</label>}
        </div>
        {useAms && (
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {plate.filaments.map((f) => (
              <label key={f.id} className="flex items-center gap-2">
                <i className="h-3 w-3 shrink-0 rounded-full border border-line-strong" style={{ background: slots.find((s) => s.id === mapping[f.id])?.color ?? 'transparent' }} />
                <span className="shrink-0">Filament {f.id}</span>
                <select className="field min-w-0 flex-1" value={mapping[f.id] ?? -1} onChange={(e) => setChosen({ ...chosen, [f.id]: Number(e.target.value) })}>
                  <option value={-1}>choose slot</option>
                  {slots.map((s) => <option key={s.id} value={s.id}>{s.label}: {s.material ?? 'unknown'}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn-primary" disabled={blocked || !can('print_start') || !can('file_upload') || t?.busy || !!live.transfer}
            onClick={() => act('/print/start', { file_id: file.id, plate: plate.index, options: payload(), plate_confirmed: false, accept_warnings: false }, { confirmKey: 'print', success: 'Print sent to printer' })}>
            <Printer size={14} aria-hidden />{file.print_count ? 'Print again' : 'Print now'}
          </button>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">Copies<input className="field w-16 text-right" inputMode="numeric" value={forever ? '∞' : copies} disabled={forever} aria-label="Copies" onChange={(e) => setCopies(e.target.value)} /></label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} />Repeat forever</label>
            <button className="btn" disabled={blocked} onClick={() => {
              void act('/queue', { file_id: file.id, plate: plate.index, copies: forever ? null : Number(copies), options: payload() }, { success: 'Added to queue' });
            }}><ListPlus size={14} aria-hidden />Add to queue</button>
          </span>
        </div>
      </div>
    </section>
  );
}
