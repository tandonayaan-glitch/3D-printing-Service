import {
  ArrowUpFromLine, Camera, CirclePause, CirclePlay, Crosshair, Fan, Flame, House, Layers3, Lightbulb, MoveDown, MoveUp, Snowflake,
  type LucideIcon,
} from 'lucide-react';
import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../lib/store';
import { Card, useCan } from './ui';

const PREHEAT = ['PLA', 'PETG', 'TPU', 'ABS'];

/** One-tap jobs built from the same checked commands as the full controls. */
export function QuickActions({ printButtons = true }: { printButtons?: boolean }) {
  const { live, act } = useStore();
  const can = useCan();
  const t = live.status?.telemetry;
  const busy = !!t?.busy;
  const homed = !!t?.homed && t.homed.x && t.homed.y && t.homed.z;
  const send = (path: string, body: Record<string, unknown>, success: string) => act(path, body, { success, idempotent: true });
  const moveOff = busy || !homed || !can('xyz_movement');
  const loaded = t?.trays.find((x) => x.id === t.active_tray);

  const button = (label: string, Icon: LucideIcon, disabled: boolean, run: () => void, tone = '') => (
    <button className="btn" disabled={disabled} onClick={run}><Icon size={14} className={tone} aria-hidden />{label}</button>
  );
  const group = (title: string, children: ReactNode) => (
    <section className="min-w-0">
      <h3 className="label mb-1.5">{title}</h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );

  return (
    <Card title="Quick actions" description={moveOff && !busy ? 'Press Home to use the park moves' : undefined}>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {group(printButtons ? 'Print and light' : 'Light and fan', <>
          {printButtons && (t?.gcode_state === 'PAUSE'
            ? button('Resume print', CirclePlay, !can('print_control'), () => send('/control/resume', {}, 'Resuming'))
            : button('Pause print', CirclePause, !can('print_control') || t?.gcode_state !== 'RUNNING', () => send('/control/pause', {}, 'Pausing')))}
          {button(t?.light_on ? 'Light off' : 'Light on', Lightbulb, !can('light_control'), () => send('/control/light', { on: !t?.light_on }, 'Light changed'), t?.light_on ? 'text-warning' : '')}
          {button(t?.part_fan ? 'Fan off' : 'Fan 100%', Fan, !can('fan_control') || busy, () => send('/control/fan', { value: t?.part_fan ? 0 : 100 }, 'Fan changed'))}
          {live.status?.connected && can('camera') && <a className="btn" href="/api/camera/snapshot" download="a1-snapshot.jpg"><Camera size={14} aria-hidden />Snapshot</a>}
        </>)}
        {group('Preheat', <>
          {PREHEAT.map((m) => (
            <button key={m} className="btn" disabled={busy || !can('temperature_control')} onClick={() => send('/control/preheat', { material: m }, `Preheating for ${m}`)}><Flame size={14} className="text-warning" aria-hidden /><span className="sr-only">Preheat </span>{m}</button>
          ))}
          {button('Cool down', Snowflake, busy || !can('temperature_control'), () => send('/control/cooldown', {}, 'Heaters and fan off'))}
        </>)}
        {group('Move', <>
          {button('Home', House, busy || !can('xyz_movement'), () => send('/motion/home', { axes: '' }, 'Homing'))}
          {button('Bed forward', MoveDown, moveOff, () => send('/motion/park', { position: 'front' }, 'Bringing the bed forward'))}
          {button('Head up', MoveUp, moveOff, () => send('/motion/park', { position: 'top' }, 'Raising the toolhead'))}
          {button('Centre', Crosshair, moveOff, () => send('/motion/park', { position: 'centre' }, 'Centring'))}
        </>)}
        {group('Filament', <>
          {button('Unload', ArrowUpFromLine, busy || !loaded || !can('filament_change'),
            () => send('/filament/change', { load: false, tray_id: loaded!.id, temperature: Math.round(((loaded!.nozzle_min ?? 190) + (loaded!.nozzle_max ?? 240)) / 2) }, 'Unloading on printer'))}
          <Link className="btn" to="/ams"><Layers3 size={14} aria-hidden />AMS lite</Link>
        </>)}
      </div>
    </Card>
  );
}
