import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useState } from 'react';
import { AmsActions } from '../components/AmsActions';
import { Printer3D } from '../components/Printer3D';
import { Card, Empty, Progress, Unavailable, useCan } from '../components/ui';
import { useStore } from '../lib/store';
import type { Tray } from '../lib/types';
import { useData } from '../lib/useData';
import { colourName } from './palette';
import { Spool } from './Spool';
import { Swatches } from './Swatches';

interface Material { name: string; nozzle_min: number; nozzle_max: number }

export default function AmsPanel() {
  const { live, act } = useStore();
  const can = useCan();
  const materials = useData<Material[]>('/filament/materials');
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ material: 'PLA', color: '#2BA84A' });
  const t = live.status?.telemetry;
  const trays = t?.trays ?? [];
  const busy = t?.gcode_state === 'RUNNING' || t?.gcode_state === 'PREPARE';

  const edit = (tray: Tray) => {
    setEditing(tray.id);
    setDraft({ material: tray.material && materials.data?.some((m) => m.name === tray.material) ? tray.material : 'PLA', color: tray.color ?? '#2BA84A' });
  };
  const chosen = trays.find((x) => x.id === editing);
  const loaded = trays.find((x) => x.id === t?.active_tray);
  /** Halfway through the spool's printing range, which is what a change needs. */
  const changeTemperature = (tray: Tray) => Math.round(((tray.nozzle_min ?? 190) + (tray.nozzle_max ?? 240)) / 2);
  const change = (load: boolean, tray: Tray) => act('/filament/change', { load, tray_id: tray.id, temperature: changeTemperature(tray) },
    { success: load ? 'Loading on printer' : 'Unloading on printer', idempotent: true });
  const locked = !can('filament_change') || busy;
  const temperature = materials.data?.find((m) => m.name === draft.material);

  return (
    <div className="space-y-5">
      <Unavailable names={['filament_change']} />
      {busy && <p className="tile text-sm text-warning">Slot colours and loading are locked while a print is running.</p>}
      {!!trays.length && (
        <div className="card flex flex-wrap items-center gap-3 !py-3 text-[13px]">
          <span className="size-6 rounded-full border border-line" style={{ background: loaded?.color ?? 'transparent' }} />
          <span className="min-w-0 flex-1">
            <b className="block">{loaded ? `${loaded.id === 254 ? 'External spool' : `Slot ${(loaded.id % 4) + 1}`} is loaded` : 'Nothing is loaded'}</b>
            <span className="text-xs text-muted">{loaded ? `${loaded.material ?? 'material not set'} · changes at ${changeTemperature(loaded)} °C` : 'Press Load on a slot below.'}</span>
          </span>
          <button className="btn" disabled={locked || !loaded} onClick={() => loaded && change(false, loaded)}><ArrowUpFromLine size={14} aria-hidden />Unload</button>
        </div>
      )}
      {trays.some((x) => x.id !== 254) && (
        <Card title="AMS lite" description={busy ? 'Locked while printing' : 'Click a spool to set its colour'}>
          <Printer3D view="ams" t={t} online className="mx-auto w-full max-w-sm" onPick={can('filament_change') && !busy ? edit : undefined} />
          <div className="mt-2 flex justify-center gap-1.5">
            {trays.filter((x) => x.id !== 254).map((x, i) => (
              <button key={x.id} className="btn" disabled={!can('filament_change') || busy} onClick={() => edit(x)}>
                <span className="size-3 rounded-full border border-line" style={{ background: x.color ?? 'transparent' }} />Slot {i + 1}
              </button>
            ))}
          </div>
          <AmsActions />
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {trays.map((tray) => (
          <div key={tray.id} className={`card flex flex-col items-center gap-2 text-center ${editing === tray.id ? '!border-accent' : ''}`}>
            <div className="label">{tray.id === 254 ? 'External spool' : `AMS slot ${(tray.id % 4) + 1}`}</div>
            <Spool color={tray.color} />
            <div className="font-semibold">{tray.material ?? 'Not set'}</div>
            <div className="text-xs text-muted">{tray.color ? colourName(tray.color) : 'no colour'}{t?.active_tray === tray.id && ' · loaded'}</div>
            {tray.remain != null && <div className="w-full text-xs text-muted"><Progress label={`Slot ${(tray.id % 4) + 1} filament left`} percent={tray.remain} />{tray.remain}% left</div>}
            <button className="btn-primary w-full" disabled={!can('filament_change') || busy} onClick={() => edit(tray)}>Set colour</button>
            {t?.active_tray === tray.id
              ? <button className="btn w-full" disabled={locked} onClick={() => change(false, tray)}><ArrowUpFromLine size={14} aria-hidden />Unload</button>
              : <button className="btn w-full" disabled={locked || !tray.material} title={tray.material ? undefined : 'Set the material first'} onClick={() => change(true, tray)}><ArrowDownToLine size={14} aria-hidden />Load</button>}
          </div>
        ))}
      </div>
      {!trays.length && <Empty>The printer has not reported any spools yet.</Empty>}
      {chosen && (
        <Card title={`What is in ${chosen.id === 254 ? 'the external spool' : `AMS slot ${(chosen.id % 4) + 1}`}?`}>
          <div className="grid gap-5 md:grid-cols-[auto_minmax(0,28rem)]">
            <div className="flex flex-col items-center gap-2"><Spool color={draft.color} size={140} /><div className="font-semibold">{colourName(draft.color)}</div></div>
            <div>
              <label className="mb-3 block text-sm">Material
                <select className="field ml-2" value={draft.material} onChange={(e) => setDraft({ ...draft, material: e.target.value })}>
                  {materials.data?.map((m) => <option key={m.name}>{m.name}</option>)}
                </select>
                {temperature && <span className="ml-2 text-muted">{temperature.nozzle_min}–{temperature.nozzle_max} °C</span>}
              </label>
              <Swatches value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
              {draft.material === 'TPU' && chosen.id !== 254 && <p className="mt-2 text-xs text-warning">Bambu advises against soft TPU in the AMS lite.</p>}
              {draft.material.endsWith('-CF') && <p className="mt-2 text-xs text-warning">Fibre filaments need a hardened steel nozzle.</p>}
              <div className="mt-4 flex gap-2">
                <button className="btn-primary" onClick={async () => { if (await act('/filament/slot', { tray_id: chosen.id, ...draft }, { success: 'Saved to printer', idempotent: true })) setEditing(null); }}>Save to printer</button>
                <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          </div>
        </Card>
      )}
      <Card title="How colour printing works on the A1">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>One AMS lite gives 4 colours. The A1 cannot take a second unit.</li>
          <li>Setting a colour here tells the printer what you loaded; it does not move anything.</li>
          <li>Colour changes purge filament into the waste chute: more changes mean more time and waste.</li>
          <li>Auto refill is switched on for every AMS print: a spare spool of the same type and colour takes over when one runs out.</li>
        </ul>
      </Card>
    </div>
  );
}
