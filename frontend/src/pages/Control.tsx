import { useState } from 'react';
import { NumberControl } from '../components/NumberControl';
import { Card, Page, Unavailable, useCan } from '../components/ui';
import { useStore } from '../lib/store';

export default function Control() {
  const { live, act } = useStore();
  const t = live.status?.telemetry;
  const off = !live.status?.connected;
  const can = useCan();
  const [cali, setCali] = useState({ bed_level: false, vibration: false, motor_noise: false });
  const send = (path: string, body: Record<string, unknown>, success?: string) =>
    act(path, body, { success: success ?? 'Accepted by printer', idempotent: true });

  return (
    <Page title="Printer Control">
      {off && <p className="text-sm text-muted">Controls are disabled until the printer is connected.</p>}
      <Unavailable names={['temperature_control', 'fan_control', 'light_control', 'speed_control', 'print_control', 'calibration', 'print_options']} />
      <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
        <Card>
          <NumberControl label="Bed temperature" unit="°C" min={0} max={100} actual={t?.bed_temp} target={t?.bed_target}
            presets={[0, 35, 55, 64, 80]} presetKind="bed" defaultValue={0} disabled={!can('temperature_control')}
            onApply={(v) => send('/control/bed', { value: v })} />
        </Card>
        <Card>
          <NumberControl label="Nozzle temperature" unit="°C" min={0} max={300} actual={t?.nozzle_temp} target={t?.nozzle_target}
            presets={[0, 180, 200, 218, 240, 280]} presetKind="nozzle" defaultValue={0} disabled={!can('temperature_control')}
            onApply={(v) => send('/control/nozzle', { value: v })} />
        </Card>
        <Card>
          <NumberControl label="Part cooling fan" unit="%" min={0} max={100} actual={t?.part_fan} presets={[0, 25, 50, 75, 100]}
            presetKind="fan" defaultValue={0} disabled={!can('fan_control')} hint="The printer reports fan speed in 15 steps."
            onApply={(v) => send('/control/fan', { value: v })} />
          <p className="mt-3 text-sm text-muted">Hotend fan: {t?.hotend_fan ?? '—'}% (automatic, not controllable). The A1 has no auxiliary or chamber fan.</p>
        </Card>
        <Card title="Light and speed">
          <div className="mb-4 flex items-center gap-2">
            <span className="text-sm">Toolhead LED: <b>{t?.light_on === true ? 'On' : t?.light_on === false ? 'Off' : 'Unknown'}</b></span>
            <button className="btn ml-auto" disabled={!can('light_control')} onClick={() => send('/control/light', { on: true })}>On</button>
            <button className="btn" disabled={!can('light_control')} onClick={() => send('/control/light', { on: false })}>Off</button>
          </div>
          <div className="label mb-1">Speed mode (during a print)</div>
          <div className="flex flex-wrap gap-2">
            {[['Silent', 50], ['Standard', 100], ['Sport', 124], ['Ludicrous', 166]].map(([name, pct], i) => (
              <button key={name} className={t?.speed_level === i + 1 ? 'btn-primary' : 'btn'} disabled={!can('speed_control') || !t?.busy}
                onClick={() => send('/control/speed-level', { level: i + 1 })}>{name} {pct}%</button>
            ))}
          </div>
        </Card>
        <Card title="Custom speed (experimental)">
          <NumberControl label="Speed override (M220)" unit="%" min={50} max={166} target={t?.speed_percent} defaultValue={100}
            presets={[50, 75, 100, 125, 150]} presetKind="speed" disabled={!can('speed_control')} hint="Not verified on a real A1."
            onApply={(v) => send('/control/feed-rate', { value: v }, 'Sent')} />
        </Card>
        <Card title="Flow rate (experimental)">
          <NumberControl label="Flow override (M221)" unit="%" min={75} max={125} defaultValue={100} disabled={!can('speed_control')}
            hint="Not verified on a real A1 and not reported back by the printer."
            onApply={(v) => send('/control/flow-rate', { value: v }, 'Sent')} />
        </Card>
        <Card title="Print">
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={!can('print_control') || t?.gcode_state !== 'RUNNING'} onClick={() => send('/control/pause', {})}>Pause</button>
            <button className="btn" disabled={!can('print_control') || t?.gcode_state !== 'PAUSE'} onClick={() => send('/control/resume', {})}>Resume</button>
            <button className="btn-danger" disabled={!can('print_control') || !t?.busy} onClick={() => send('/control/stop', {})}>Stop</button>
            <button className="btn" disabled={!can('print_control') || !t?.errors.length} onClick={() => send('/control/clear-error', {})}>Clear error</button>
          </div>
          <div className="mt-4 space-y-2">
            {([['timelapse', 'Timelapse'], ['camera_record', 'Camera recording'], ['auto_recovery', 'Step-loss auto recovery'], ['sound_enable', 'Prompt sounds']] as const).map(([name, label]) => (
              <div key={name} className="flex items-center gap-2 text-sm">
                <span className="flex-1">{label}</span>
                <button className="btn" disabled={!can('print_options')} onClick={() => send('/control/option', { name, enabled: true })}>Enable</button>
                <button className="btn" disabled={!can('print_options')} onClick={() => send('/control/option', { name, enabled: false })}>Disable</button>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Calibration">
          {([['bed_level', 'Bed levelling'], ['vibration', 'Vibration compensation'], ['motor_noise', 'Motor noise cancellation']] as const).map(([key, label]) => (
            <label key={key} className="mb-1 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={cali[key]} onChange={(e) => setCali({ ...cali, [key]: e.target.checked })} />{label}
            </label>
          ))}
          <button className="btn mt-2" disabled={!can('calibration') || t?.busy || !Object.values(cali).some(Boolean)}
            onClick={() => send('/control/calibrate', cali, 'Calibration started')}>Start calibration</button>
          <p className="mt-2 text-xs text-muted">Flow dynamics calibration is selected per print instead.</p>
        </Card>
      </div>
    </Page>
  );
}
