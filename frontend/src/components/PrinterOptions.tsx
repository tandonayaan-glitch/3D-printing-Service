import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { Card, useCan } from './ui';

export const PRINT_OPTIONS = [['auto_recovery', 'Step-loss auto recovery'], ['filament_tangle_detect', 'Filament tangle detection'],
  ['nozzle_blob_detect', 'Nozzle clumping detection'], ['sound_enable', 'Prompt sounds']] as const;
export const CAMERA_OPTIONS = [['timelapse', 'Timelapse'], ['camera_record', 'Camera recording']] as const;
const CALIBRATIONS = [['bed_level', 'Bed levelling'], ['vibration', 'Vibration compensation'], ['motor_noise', 'Motor noise cancellation']] as const;

/** On and Off for each option: the printer does not report which one is set. */
export function OptionRows({ options }: { options: readonly (readonly [string, string])[] }) {
  const { act } = useStore();
  const can = useCan();
  const send = (name: string, enabled: boolean) => act('/control/option', { name, enabled }, { success: 'Accepted by printer', idempotent: true });
  return (
    <ul className="divide-rows">
      {options.map(([name, label]) => (
        <li key={name} className="flex items-center gap-2 py-2 text-[13px]">
          <span className="min-w-0 flex-1">{label}</span>
          <button className="btn" disabled={!can('print_options')} aria-label={`Enable ${label}`} onClick={() => send(name, true)}>On</button>
          <button className="btn" disabled={!can('print_options')} aria-label={`Disable ${label}`} onClick={() => send(name, false)}>Off</button>
        </li>
      ))}
    </ul>
  );
}

export function Calibration() {
  const { live, act } = useStore();
  const can = useCan();
  const [cali, setCali] = useState({ bed_level: false, vibration: false, motor_noise: false });
  return (
    <Card title="Calibration" icon={Wrench} description="Moves and heats the printer for several minutes. The build plate must be empty.">
      {CALIBRATIONS.map(([key, label]) => (
        <label key={key} className="mb-2 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={cali[key]} onChange={(e) => setCali({ ...cali, [key]: e.target.checked })} />{label}
        </label>
      ))}
      <button className="btn-primary mt-1" disabled={!can('calibration') || live.status?.telemetry.busy || !Object.values(cali).some(Boolean)}
        onClick={() => act('/control/calibrate', cali, { success: 'Calibration started', idempotent: true })}>Start calibration</button>
      <p className="mt-2 text-xs text-muted">Flow dynamics calibration is selected per print instead.</p>
    </Card>
  );
}
