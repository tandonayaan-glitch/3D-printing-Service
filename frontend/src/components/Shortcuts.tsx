import { Flame, House, Lightbulb, Snowflake, type LucideIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { BedClear } from './BedClear';
import { useCan } from './ui';

/** The few things wanted most often, as big buttons at the top of the dashboard. */
export function Shortcuts() {
  const { live, act } = useStore();
  const can = useCan();
  const t = live.status?.telemetry;
  const busy = !!t?.busy;
  const send = (path: string, body: Record<string, unknown>, success: string) => act(path, body, { success, idempotent: true });
  const big = (label: string, Icon: LucideIcon, disabled: boolean, run: () => void) => (
    <button className="btn !h-16 flex-col !gap-1" disabled={disabled} onClick={run}><Icon size={20} className="text-accent" aria-hidden />{label}</button>
  );
  return (
    <div className="grid grid-cols-5 gap-1.5 sm:gap-2 [&>button]:!h-16 [&>button]:flex-col [&>button]:!gap-1 [&>button]:!px-1 [&>button]:!whitespace-normal [&>button]:text-center [&>button]:leading-tight max-sm:[&>button]:text-[11px]" role="group" aria-label="Shortcuts">
      {big('Preheat PLA', Flame, busy || !can('temperature_control'), () => send('/control/preheat', { material: 'PLA' }, 'Preheating for PLA'))}
      {big('Cool down', Snowflake, busy || !can('temperature_control'), () => send('/control/cooldown', {}, 'Heaters and fan off'))}
      {big(t?.light_on ? 'Light off' : 'Light on', Lightbulb, !can('light_control'), () => send('/control/light', { on: !t?.light_on }, 'Light changed'))}
      {big('Home', House, busy || !can('xyz_movement'), () => send('/motion/home', { axes: '' }, 'Homing'))}
      <BedClear label="Clear the bed" />
    </div>
  );
}
