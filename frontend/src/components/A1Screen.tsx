import {
  ArrowLeft, Camera, CirclePause, CirclePlay, CircleStop, Eraser, Fan, FileBox, Flame, Gauge, House, Info, Layers3, Lightbulb, Lock, Move3d,
  Settings, SlidersHorizontal, Smartphone, SquareStack, Thermometer, Wifi, Wrench, type LucideIcon,
} from 'lucide-react';
import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { duration, jobName, value } from '../lib/format';
import { BED_PRESETS, FAN_PRESETS, NOZZLE_PRESETS } from '../lib/presets';
import { useStore } from '../lib/store';
import type { LibraryFile, Tray } from '../lib/types';
import { useData } from '../lib/useData';
import { Spool } from '../studio/Spool';
import { Swatches } from '../studio/Swatches';
import { AmsActions } from './AmsActions';
import { BedClear } from './BedClear';
import { JogPad } from './JogPad';
import { PlateCard } from './PlateCard';
import { DeviceFacts, NetworkFacts, SCREEN_ONLY } from './PrinterFacts';
import { Calibration, CAMERA_OPTIONS, OptionRows, PRINT_OPTIONS } from './PrinterOptions';
import { SkipObjects } from './SkipObjects';
import { Progress, useCan } from './ui';

type Tab = 'home' | 'control' | 'filament' | 'settings';
const TABS: [Tab, string, LucideIcon][] = [['home', 'Home', House], ['control', 'Control', Move3d], ['filament', 'Filament', Layers3], ['settings', 'Settings', Settings]];
const SPEEDS = ['Silent', 'Standard', 'Sport', 'Ludicrous'] as const;

const useSend = () => {
  const { act } = useStore();
  return (path: string, body: Record<string, unknown> = {}) => act(path, body, { success: 'Accepted by printer', idempotent: true });
};

function Tile({ icon: Icon, label, sub, onClick, disabled }: { icon: LucideIcon; label: string; sub?: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-panel-2 p-2 text-center hover:bg-line disabled:cursor-default disabled:opacity-45" onClick={onClick} disabled={disabled}>
      <Icon size={24} className="text-accent" aria-hidden />
      <span className="text-[13px] font-semibold">{label}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </button>
  );
}

/** A number with minus, plus and one-tap values, the way a small touchscreen sets one. */
function Dial({ label, unit, actual, target, step, max, presets, disabled, apply }: {
  label: string; unit: string; actual: number | null; target: number | null; step: number; max: number;
  presets: readonly (readonly [number, string])[]; disabled: boolean; apply: (v: number) => void;
}) {
  const set = (v: number) => apply(Math.min(max, Math.max(0, Math.round(v))));
  return (
    <div className="rounded-xl bg-panel-2 p-3">
      <div className="flex items-baseline justify-between"><span className="text-[13px] font-semibold">{label}</span>
        <span className="tabular-nums"><b className="text-xl">{value(actual, unit)}</b>{target !== null && <span className="text-muted"> / {target}{unit}</span>}</span></div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button className="btn" disabled={disabled} aria-label={`Lower ${label}`} onClick={() => set((target ?? actual ?? 0) - step)}>−{step}</button>
        <button className="btn" disabled={disabled} aria-label={`Raise ${label}`} onClick={() => set((target ?? actual ?? 0) + step)}>+{step}</button>
        {presets.map(([v, name]) => <button key={v} className="chip" disabled={disabled} onClick={() => set(v)}>{name} {v || ''}</button>)}
      </div>
    </div>
  );
}

function Home({ files, go }: { files: () => void; go: (t: Tab) => void }) {
  const { live } = useStore();
  const can = useCan();
  const send = useSend();
  const t = live.status!.telemetry;
  const [skip, setSkip] = useState(false);
  if (t.busy) {
    return (
      <div className="space-y-3">
        <div className="flex items-end justify-between gap-3"><b className="min-w-0 break-words">{jobName(t.job_name)}</b><b className="text-2xl tabular-nums">{Math.floor(t.progress ?? 0)}%</b></div>
        <Progress percent={t.progress ?? 0} />
        <p className="text-xs text-muted">{t.stage ?? t.gcode_state} · layer {value(t.layer)}/{t.total_layers ?? '—'} · {t.remaining_min === null ? '—' : duration(t.remaining_min * 60)} left · nozzle {value(t.nozzle_temp, '°')} · bed {value(t.bed_temp, '°')}</p>
        <div className="grid grid-cols-3 gap-2">
          {t.gcode_state === 'PAUSE'
            ? <Tile icon={CirclePlay} label="Resume" disabled={!can('print_control')} onClick={() => send('/control/resume')} />
            : <Tile icon={CirclePause} label="Pause" disabled={!can('print_control') || t.gcode_state !== 'RUNNING'} onClick={() => send('/control/pause')} />}
          <Tile icon={CircleStop} label="Stop" disabled={!can('print_control')} onClick={() => send('/control/stop')} />
          <Tile icon={SquareStack} label="Skip objects" onClick={() => setSkip(!skip)} />
          <Tile icon={Gauge} label="Speed" sub={t.speed_name} onClick={() => go('control')} />
          <Tile icon={Lightbulb} label="Light" sub={t.light_on ? 'On' : 'Off'} disabled={!can('light_control')} onClick={() => send('/control/light', { on: !t.light_on })} />
          {!!t.errors.length && <Tile icon={Eraser} label="Clear error" disabled={!can('print_control')} onClick={() => send('/control/clear-error')} />}
        </div>
        {skip && <SkipObjects />}
      </div>
    );
  }
  return (
    <div className="grid h-full grid-cols-3 grid-rows-2 gap-2">
      <div className="col-span-2 grid"><Tile icon={FileBox} label="Print files" onClick={files} /></div>
      <Tile icon={Flame} label="Nozzle" sub={value(t.nozzle_temp, '°')} onClick={() => go('control')} />
      <Tile icon={Thermometer} label="Bed" sub={value(t.bed_temp, '°')} onClick={() => go('control')} />
      <Tile icon={Lightbulb} label="Light" sub={t.light_on ? 'On' : 'Off'} disabled={!can('light_control')} onClick={() => send('/control/light', { on: !t.light_on })} />
      <Tile icon={Layers3} label="Filament" sub={t.trays.find((x) => x.id === t.active_tray)?.material ?? 'None loaded'} onClick={() => go('filament')} />
      {!!t.errors.length && <Tile icon={Eraser} label="Clear error" sub={t.errors[0].code} disabled={!can('print_control')} onClick={() => send('/control/clear-error')} />}
    </div>
  );
}

function Files() {
  const listing = useData<{ files: LibraryFile[] }>('/files').data;
  const [open, setOpen] = useState<number | null>(null);
  const file = listing?.files.find((f) => f.id === open);
  if (file) {
    return (
      <div className="space-y-2">
        <button className="btn" onClick={() => setOpen(null)}><ArrowLeft size={14} aria-hidden />All files</button>
        <b className="block break-words">{file.name}</b>
        {file.meta.plates.map((p) => <PlateCard key={p.index} file={file} plate={p} />)}
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      {listing?.files.map((f) => (
        <button key={f.id} className="btn !h-11 w-full !justify-between !rounded-xl" onClick={() => setOpen(f.id)}>
          <span className="min-w-0 truncate">{f.name}</span><span className="text-xs text-muted">{duration(f.meta.plates[0].print_seconds)}</span>
        </button>
      ))}
      {listing && !listing.files.length && <p className="text-muted">No files yet. <Link className="text-accent underline" to="/upload">Upload one</Link>.</p>}
    </div>
  );
}

function Control() {
  const { live, act } = useStore();
  const can = useCan();
  const send = useSend();
  const t = live.status!.telemetry;
  const [part, setPart] = useState<'move' | 'heat' | 'fan' | 'extruder'>('move');
  const heat = !can('temperature_control');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {([['move', 'Move'], ['heat', 'Temperature'], ['fan', 'Fan and speed'], ['extruder', 'Extruder']] as const).map(([id, label]) => (
          <button key={id} className={part === id ? 'btn-primary' : 'btn'} aria-pressed={part === id} onClick={() => setPart(id)}>{label}</button>
        ))}
      </div>
      {part === 'move' && <JogPad />}
      {part === 'heat' && (
        <>
          <Dial label="Nozzle" unit="°" actual={t.nozzle_temp} target={t.nozzle_target} step={5} max={300} presets={NOZZLE_PRESETS} disabled={heat} apply={(v) => send('/control/nozzle', { value: v })} />
          <Dial label="Bed" unit="°" actual={t.bed_temp} target={t.bed_target} step={5} max={100} presets={BED_PRESETS} disabled={heat} apply={(v) => send('/control/bed', { value: v })} />
        </>
      )}
      {part === 'fan' && (
        <>
          <Dial label="Part fan" unit="%" actual={t.part_fan} target={null} step={10} max={100} presets={FAN_PRESETS} disabled={!can('fan_control')} apply={(v) => send('/control/fan', { value: v })} />
          <div className="grid grid-cols-4 gap-1.5">
            {SPEEDS.map((name, i) => <button key={name} className={`${t.speed_level === i + 1 ? 'btn-primary' : 'btn'} !px-1`} disabled={!can('speed_control') || !t.busy} onClick={() => send('/control/speed-level', { level: i + 1 })}>{name}</button>)}
          </div>
          {!t.busy && <p className="text-xs text-muted">Speed modes work during a print.</p>}
        </>
      )}
      {part === 'extruder' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {([[10, 'Extrude 10 mm'], [-10, 'Retract 10 mm']] as const).map(([d, label]) => (
              <button key={d} className="btn !h-12" disabled={!can('extruder') || t.busy} onClick={() => act('/filament/extrude', { distance: d }, { idempotent: true })}>{label}</button>
            ))}
          </div>
          <p className="text-xs text-muted">The nozzle must be at printing temperature. It is {value(t.nozzle_temp, '°')}.</p>
        </div>
      )}
    </div>
  );
}

function Filament() {
  const { live } = useStore();
  const can = useCan();
  const send = useSend();
  const t = live.status!.telemetry;
  const materials = useData<{ name: string }[]>('/filament/materials').data;
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ material: 'PLA', color: '#2BA84A' });
  const tray = t.trays.find((x) => x.id === editing);
  const name = (x: Tray) => (x.id === 254 ? 'Ext' : `A${(x.id % 4) + 1}`);
  const heat = (x: Tray) => Math.round(((x.nozzle_min ?? 190) + (x.nozzle_max ?? 240)) / 2);
  const locked = !can('filament_change') || t.busy;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-center gap-2">
        {t.trays.map((x) => (
          <button key={x.id} className={`flex w-16 cursor-pointer flex-col items-center rounded-xl border-2 p-1.5 ${editing === x.id ? 'border-accent' : 'border-transparent'} bg-panel-2`} aria-pressed={editing === x.id}
            onClick={() => { setEditing(x.id); setDraft({ material: x.material && materials?.some((m) => m.name === x.material) ? x.material : 'PLA', color: x.color ?? '#2BA84A' }); }}>
            <Spool color={x.color} size={40} />
            <b className="text-xs">{name(x)}{t.active_tray === x.id && ' ●'}</b>
            <span className="text-[11px] text-muted">{x.material ?? '—'}</span>
          </button>
        ))}
      </div>
      {!tray ? <p className="text-center text-xs text-muted">Tap a spool. ● marks the loaded one.</p> : (
        <div className="space-y-2 rounded-xl bg-panel-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <b className="mr-auto">{name(tray)}{tray.remain != null && <span className="font-normal text-muted"> · {tray.remain}% left</span>}</b>
            <button className="btn" disabled={locked || !tray.material} onClick={() => send('/filament/change', { load: true, tray_id: tray.id, temperature: heat(tray) })}>Load</button>
            <button className="btn" disabled={locked || t.active_tray !== tray.id} onClick={() => send('/filament/change', { load: false, tray_id: tray.id, temperature: heat(tray) })}>Unload</button>
          </div>
          <label className="flex items-center gap-2 text-[13px]">Material
            <select className="field" value={draft.material} onChange={(e) => setDraft({ ...draft, material: e.target.value })}>{materials?.map((m) => <option key={m.name}>{m.name}</option>)}</select>
          </label>
          <Swatches value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
          <button className="btn-primary" disabled={locked} onClick={() => send('/filament/slot', { tray_id: tray.id, ...draft })}>Save to printer</button>
        </div>
      )}
    </div>
  );
}

type Menu = 'wifi' | 'print' | 'ams' | 'camera' | 'calibration' | 'device' | 'maintenance' | 'screen';
const MENUS: [Menu, string, LucideIcon][] = [
  ['wifi', 'WLAN', Wifi], ['print', 'Print options', SlidersHorizontal], ['ams', 'AMS options', Layers3], ['camera', 'Camera', Camera],
  ['calibration', 'Calibration', Wrench], ['maintenance', 'Maintenance', Fan], ['device', 'Device', Info], ['screen', 'Screen only', Lock],
];

function SettingsMenu() {
  const [menu, setMenu] = useState<Menu | null>(null);
  if (!menu) {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{MENUS.map(([id, label, icon]) => <Tile key={id} icon={icon} label={label} onClick={() => setMenu(id)} />)}</div>
        <BedClear />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <button className="btn" onClick={() => setMenu(null)}><ArrowLeft size={14} aria-hidden />Settings</button>
      <b className="block">{MENUS.find((m) => m[0] === menu)![1]}</b>
      {menu === 'wifi' && <><NetworkFacts /><p className="text-xs text-muted">Joining a network is only possible on the printer itself.</p></>}
      {menu === 'print' && <OptionRows options={PRINT_OPTIONS} />}
      {menu === 'ams' && <AmsActions />}
      {menu === 'camera' && <><OptionRows options={CAMERA_OPTIONS} /><Link className="btn" to="/live"><Camera size={14} aria-hidden />Live view</Link></>}
      {menu === 'calibration' && <Calibration />}
      {menu === 'maintenance' && <div className="flex flex-wrap gap-2"><Link className="btn" to="/maintenance">Service reminders</Link><Link className="btn" to="/nozzles">Nozzle record</Link></div>}
      {menu === 'device' && <><DeviceFacts /><Link className="btn" to="/settings">Connection and SD card files</Link></>}
      {menu === 'screen' && <ul className="divide-rows">{SCREEN_ONLY.map(([what, why]) => <li key={what} className="py-1.5"><b className="block text-[13px]">{what}</b><span className="text-xs text-muted">{why}</span></li>)}</ul>}
    </div>
  );
}

/** A working stand-in for the A1's touchscreen. Every button uses the same checked commands as the rest of the app. */
export function A1Screen() {
  const { live } = useStore();
  const [tab, setTab] = useState<Tab>('home');
  const [files, setFiles] = useState(false);
  // Tapping a tab again goes back to its first page.
  const [visit, setVisit] = useState(0);
  const online = !!live.status?.connected;
  const t = live.status?.telemetry;
  const go = (next: Tab) => { setTab(next); setFiles(false); setVisit((n) => n + 1); };
  return (
    <figure className="mx-auto w-full max-w-2xl">
      <div className="rounded-[28px] bg-neutral-800 p-3 shadow-xl">
        <div className="a1-screen dark flex h-[27rem] overflow-hidden sm:aspect-[4/3] sm:h-auto rounded-xl bg-bg text-ink" role="region" aria-label="A1 touchscreen">
          <nav className="flex w-16 shrink-0 flex-col border-r border-line bg-panel" aria-label="Screen menu">
            {TABS.map(([id, label, Icon]) => (
              <button key={id} className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-[11px] font-medium ${tab === id ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}
                aria-current={tab === id} onClick={() => go(id)}><Icon size={20} aria-hidden />{label}</button>
            ))}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-xs text-muted">
              <span className="font-semibold text-ink">{files ? 'Print files' : TABS.find((x) => x[0] === tab)![1]}</span>
              <span className="flex items-center gap-2 truncate">
                {live.status?.simulated && <span className="text-warning">Simulator</span>}
                <span>{online ? t!.gcode_state ?? 'Unknown' : 'Offline'}</span>
                {online && t!.wifi_signal && <span className="flex items-center gap-1"><Wifi size={12} aria-hidden />{t!.wifi_signal}</span>}
              </span>
            </div>
            <div key={visit} className="min-h-0 flex-1 overflow-y-auto p-3 text-[13px]">
              {!online ? <p className="grid h-full place-items-center text-center text-muted"><span><Smartphone size={28} className="mx-auto mb-2" aria-hidden />The printer is not connected.<br /><Link className="text-accent underline" to="/settings">Connect it</Link></span></p>
                : files ? <Files />
                  : tab === 'home' ? <Home files={() => setFiles(true)} go={go} />
                    : tab === 'control' ? <Control />
                      : tab === 'filament' ? <Filament />
                        : <SettingsMenu />}
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted">Modelled on the A1's screen from memory, not copied from it: labels and layout will differ from yours.</figcaption>
    </figure>
  );
}
