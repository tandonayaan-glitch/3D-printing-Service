import { CirclePause, CirclePlay, CircleStop, Eraser, Fan, Flame, Gauge, Lightbulb, SlidersHorizontal, Thermometer, Wrench } from 'lucide-react';
import { useState } from 'react';
import { NumberControl } from '../components/NumberControl';
import { Calibration, CAMERA_OPTIONS, OptionRows, PRINT_OPTIONS } from '../components/PrinterOptions';
import { PrinterLayout } from '../components/PrinterSide';
import { QuickActions } from '../components/QuickActions';
import { Callout, Card, Disconnected, Page, Segmented, Unavailable, useCan } from '../components/ui';
import { jobName } from '../lib/format';
import { BED_PRESETS, FAN_PRESETS, NOZZLE_PRESETS, SPEED_PRESETS } from '../lib/presets';
import { useStore } from '../lib/store';

type Section = 'temperature' | 'cooling' | 'speed' | 'job' | 'maintenance';
const MODES = [['Silent', 50], ['Standard', 100], ['Sport', 124], ['Ludicrous', 166]] as const;
export default function Control() {
  const { live, act } = useStore();
  const t = live.status?.telemetry;
  const can = useCan();
  const [section, setSection] = useState<Section>('temperature');
  const send = (path: string, body: Record<string, unknown>, success?: string) =>
    act(path, body, { success: success ?? 'Accepted by printer', idempotent: true });

  return (
    <Page title="Printer Control" description="Temperatures, cooling, speed and the current job." actions={
      <Segmented label="Section" value={section} onChange={setSection} options={[
        ['temperature', <><Thermometer size={14} aria-hidden />Temperature</>], ['cooling', <><Fan size={14} aria-hidden />Cooling & light</>],
        ['speed', <><Gauge size={14} aria-hidden />Speed & flow</>], ['job', <><SlidersHorizontal size={14} aria-hidden />Job & options</>],
        ['maintenance', <><Wrench size={14} aria-hidden />Calibration</>],
      ]} />}>
      <Disconnected />
      <Unavailable names={['temperature_control', 'fan_control', 'light_control', 'speed_control', 'print_control', 'calibration', 'print_options']} />
      <PrinterLayout>
        <QuickActions />
        {section === 'temperature' && (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Bed" icon={Thermometer}>
                <NumberControl label="Bed temperature" unit="°C" min={0} max={100} actual={t?.bed_temp} target={t?.bed_target}
                  presets={[...BED_PRESETS]} presetKind="bed" defaultValue={0} disabled={!can('temperature_control')}
                  onApply={(v) => send('/control/bed', { value: v })} />
              </Card>
              <Card title="Nozzle" icon={Flame}>
                <NumberControl label="Nozzle temperature" unit="°C" min={0} max={300} actual={t?.nozzle_temp} target={t?.nozzle_target}
                  presets={[...NOZZLE_PRESETS]} presetKind="nozzle" defaultValue={0} disabled={!can('temperature_control')}
                  onApply={(v) => send('/control/nozzle', { value: v })} />
              </Card>
            </div>
            <Callout tone="warning" title="Hot surfaces">The nozzle reaches 300 °C and the bed 100 °C. Never leave a heated printer unattended.</Callout>
          </>
        )}
        {section === 'cooling' && (
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Part cooling fan" icon={Fan}>
              <NumberControl label="Part cooling fan" unit="%" min={0} max={100} actual={t?.part_fan} presets={[...FAN_PRESETS]}
                presetKind="fan" defaultValue={0} disabled={!can('fan_control')} hint="The printer reports fan speed in 15 steps."
                onApply={(v) => send('/control/fan', { value: v })} />
              <p className="mt-3 text-xs text-muted">Hotend fan: {t?.hotend_fan ?? '—'}% (automatic, not controllable). The A1 has no auxiliary or chamber fan.</p>
            </Card>
            <Card title="Toolhead LED" icon={Lightbulb}>
              <p className="mb-3 text-[13px]">Currently <b>{t?.light_on === true ? 'on' : t?.light_on === false ? 'off' : 'unknown'}</b></p>
              <div className="grid grid-cols-2 gap-2">
                <button className={t?.light_on ? 'btn-primary' : 'btn'} disabled={!can('light_control')} onClick={() => send('/control/light', { on: true })}>On</button>
                <button className={t?.light_on === false ? 'btn-primary' : 'btn'} disabled={!can('light_control')} onClick={() => send('/control/light', { on: false })}>Off</button>
              </div>
            </Card>
          </div>
        )}
        {section === 'speed' && (
          <>
            <Card title="Speed mode" icon={Gauge} description="The printer's own modes, during a print">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {MODES.map(([name, pct], i) => (
                  <button key={name} className={`${t?.speed_level === i + 1 ? 'btn-primary' : 'btn'} !h-14 flex-col !gap-0`} disabled={!can('speed_control') || !t?.busy}
                    onClick={() => send('/control/speed-level', { level: i + 1 })}><span>{name} </span><span className="text-xs font-normal opacity-70">{pct}%</span></button>
                ))}
              </div>
              {!t?.busy && <p className="mt-2 text-xs text-muted">Available while a print is running.</p>}
            </Card>
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Custom speed (experimental)">
                <NumberControl label="Speed override (M220)" unit="%" min={50} max={166} target={t?.speed_percent} defaultValue={100}
                  presets={[...SPEED_PRESETS]} presetKind="speed" disabled={!can('speed_control')} hint="Not verified on a real A1."
                  onApply={(v) => send('/control/feed-rate', { value: v }, 'Sent')} />
              </Card>
              <Card title="Flow rate (experimental)">
                <NumberControl label="Flow override (M221)" unit="%" min={75} max={125} defaultValue={100} disabled={!can('speed_control')}
                  hint="Not verified on a real A1 and not reported back by the printer."
                  onApply={(v) => send('/control/flow-rate', { value: v }, 'Sent')} />
              </Card>
            </div>
          </>
        )}
        {section === 'job' && (
          <>
            <Card title="Current job" description={t?.busy ? `${jobName(t.job_name)} · ${t.progress ?? 0}%` : 'Nothing is printing'}>
              <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={!can('print_control') || t?.gcode_state !== 'RUNNING'} onClick={() => send('/control/pause', {})}><CirclePause size={14} aria-hidden />Pause</button>
                <button className="btn" disabled={!can('print_control') || t?.gcode_state !== 'PAUSE'} onClick={() => send('/control/resume', {})}><CirclePlay size={14} aria-hidden />Resume</button>
                <button className="btn-danger" disabled={!can('print_control') || !t?.busy} onClick={() => send('/control/stop', {})}><CircleStop size={14} aria-hidden />Stop</button>
                <button className="btn" disabled={!can('print_control') || !t?.errors.length} onClick={() => send('/control/clear-error', {})}><Eraser size={14} aria-hidden />Clear error</button>
              </div>
            </Card>
            <Card title="Printer options" description="The printer does not report these, so both actions are offered.">
              <OptionRows options={[...PRINT_OPTIONS, ...CAMERA_OPTIONS]} />
              <p className="mt-2 text-xs text-muted">AMS options are on the Printer screen page.</p>
            </Card>
          </>
        )}
        {section === 'maintenance' && <Calibration />}
      </PrinterLayout>
    </Page>
  );
}
