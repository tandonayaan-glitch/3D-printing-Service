import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, House, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { Segmented, useCan } from './ui';

const STEPS = [0.1, 1, 10, 50];

/** Compact XY and Z jog pad with home, using the same checked moves as the Motion page. */
export function JogPad() {
  const { live, act } = useStore();
  const can = useCan();
  const [step, setStep] = useState(10);
  const blocked = !can('xyz_movement') || !!live.status?.telemetry.busy || live.motion_busy > 0;
  const key = (label: string, Icon: LucideIcon, run: () => void, place = '') => (
    <button className={`btn !h-12 !px-2 ${place}`} disabled={blocked} onClick={run} aria-label={label} title={label}><Icon size={17} aria-hidden /></button>
  );
  const jog = (axis: string, sign: number) => () => void act('/motion/jog', { axis, distance: sign * step }, { idempotent: true });
  const home = (axes: string) => () => void act('/motion/home', { axes }, { idempotent: true });
  return (
    <div className="space-y-2">
      <Segmented label="Step in millimetres" value={step} onChange={setStep} options={STEPS.map((s) => [s, `${s} mm`] as const)} />
      <div className="flex max-w-xs gap-3">
        <div className="grid flex-1 grid-cols-3 gap-1.5">
          {key('Bed forward (Y +)', ArrowUp, jog('y', 1), 'col-start-2')}
          {key('Head left (X −)', ArrowLeft, jog('x', -1), 'col-start-1 row-start-2')}
          {key('Home all axes', House, home(''), 'col-start-2 row-start-2')}
          {key('Head right (X +)', ArrowRight, jog('x', 1), 'col-start-3 row-start-2')}
          {key('Bed back (Y −)', ArrowDown, jog('y', -1), 'col-start-2 row-start-3')}
        </div>
        <div className="grid w-16 gap-1.5">
          {key('Head up (Z +)', ArrowUp, jog('z', 1))}
          {key('Home Z', House, home('Z'))}
          {key('Head down (Z −)', ArrowDown, jog('z', -1))}
        </div>
      </div>
    </div>
  );
}
