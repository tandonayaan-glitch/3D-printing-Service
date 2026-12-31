import { ArrowUpFromLine, Camera, Crosshair, Flame, MoveDown, Snowflake } from 'lucide-react';
import { useStore } from '../lib/store';
import { Card, useCan } from './ui';

const PREHEAT = ['PLA', 'PETG', 'TPU', 'ABS'];

/** One-tap jobs built from the same checked commands as the full controls. */
export function QuickActions() {
  const { live, act } = useStore();
  const can = useCan();
  const t = live.status?.telemetry;
  const busy = !!t?.busy;
  const homed = !!t?.homed && t.homed.x && t.homed.y && t.homed.z;
  const send = (path: string, body: Record<string, unknown>, success: string) => act(path, body, { success, idempotent: true });
  const moveOff = busy || !homed || !can('xyz_movement');
  return (
    <Card title="Quick actions" description={moveOff && !busy ? 'Home all axes to use the park moves' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        {PREHEAT.map((m) => (
          <button key={m} className="btn" disabled={busy || !can('temperature_control')} onClick={() => send('/control/preheat', { material: m }, `Preheating for ${m}`)}><Flame size={14} className="text-warning" aria-hidden />Preheat {m}</button>
        ))}
        <button className="btn" disabled={busy || !can('temperature_control')} onClick={() => send('/control/cooldown', {}, 'Heaters and fan off')}><Snowflake size={14} aria-hidden />Cool down</button>
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <button className="btn" disabled={moveOff} onClick={() => send('/motion/park', { position: 'front' }, 'Bringing the bed forward')}><MoveDown size={14} aria-hidden />Bed forward</button>
        <button className="btn" disabled={moveOff} onClick={() => send('/motion/park', { position: 'top' }, 'Raising the toolhead')}><ArrowUpFromLine size={14} aria-hidden />Head up</button>
        <button className="btn" disabled={moveOff} onClick={() => send('/motion/park', { position: 'centre' }, 'Centring')}><Crosshair size={14} aria-hidden />Centre</button>
        {live.status?.connected && can('camera') && <a className="btn" href="/api/camera/snapshot" download="a1-snapshot.jpg"><Camera size={14} aria-hidden />Snapshot</a>}
      </div>
    </Card>
  );
}
