import { Box, Camera, Fan, Layers3, ListChecks, Lock, Move3d, SlidersHorizontal, Smartphone, SquareStack, Thermometer, Wifi } from 'lucide-react';
import { Link } from 'react-router-dom';
import { A1Screen } from '../components/A1Screen';
import { AmsActions } from '../components/AmsActions';
import { JogPad } from '../components/JogPad';
import { NumberControl } from '../components/NumberControl';
import { DeviceFacts, NetworkFacts, SCREEN_ONLY } from '../components/PrinterFacts';
import { Calibration, CAMERA_OPTIONS, OptionRows, PRINT_OPTIONS } from '../components/PrinterOptions';
import { QuickActions } from '../components/QuickActions';
import { SkipObjects } from '../components/SkipObjects';
import { Card, Disconnected, Page, Unavailable, useCan } from '../components/ui';
import { BED_PRESETS, FAN_PRESETS, NOZZLE_PRESETS, SPEED_PRESETS } from '../lib/presets';
import { useStore } from '../lib/store';

const LINKS = [['/control', 'Temperatures, fan, light and speed'], ['/movement', 'Move and home'], ['/filament', 'Extrude, load and unload'],
  ['/ams', 'Slot colours and materials'], ['/nozzles', 'Nozzles'], ['/maintenance', 'Maintenance'], ['/settings', 'Printer connection and SD card files']] as const;

export default function PrinterScreen() {
  const { live, act } = useStore();
  const can = useCan();
  const t = live.status?.telemetry;
  const send = (path: string, body: Record<string, unknown>) => act(path, body, { success: 'Accepted by printer', idempotent: true });
  const heat = !can('temperature_control');
  return (
    <Page title="Printer screen" description="The A1's touchscreen, as a drawing you can tap and as plain controls.">
      <Disconnected />
      <Unavailable names={['print_options', 'calibration', 'filament_change']} />
      <A1Screen />
      <p className="tile text-[13px] text-muted">Nothing here has been tried on a real A1. After changing a switch, check it on the printer's own screen.</p>
      <QuickActions />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Nozzle and bed" icon={Thermometer}>
          <div className="space-y-4">
            <NumberControl label="Nozzle temperature" unit="°C" min={0} max={300} actual={t?.nozzle_temp} target={t?.nozzle_target} presets={[...NOZZLE_PRESETS]} disabled={heat} onApply={(v) => send('/control/nozzle', { value: v })} />
            <NumberControl label="Bed temperature" unit="°C" min={0} max={100} actual={t?.bed_temp} target={t?.bed_target} presets={[...BED_PRESETS]} disabled={heat} onApply={(v) => send('/control/bed', { value: v })} />
          </div>
        </Card>
        <Card title="Fan and speed" icon={Fan}>
          <div className="space-y-4">
            <NumberControl label="Part cooling fan" unit="%" min={0} max={100} actual={t?.part_fan} presets={[...FAN_PRESETS]} disabled={!can('fan_control')} onApply={(v) => send('/control/fan', { value: v })} />
            <NumberControl label="Speed override (experimental)" unit="%" min={50} max={166} target={t?.speed_percent} presets={[...SPEED_PRESETS]} disabled={!can('speed_control')} onApply={(v) => send('/control/feed-rate', { value: v })} />
            <NumberControl label="Flow override (experimental)" unit="%" min={75} max={125} defaultValue={100} disabled={!can('speed_control')} onApply={(v) => send('/control/flow-rate', { value: v })} />
          </div>
        </Card>
        <Card title="Move" icon={Move3d}><JogPad /></Card>
        <Card title="Skip objects" icon={SquareStack}><SkipObjects /></Card>
        <Card title="Print options" icon={SlidersHorizontal}><OptionRows options={PRINT_OPTIONS} /></Card>
        <Card title="Camera" icon={Camera}><OptionRows options={CAMERA_OPTIONS} /></Card>
      </div>
      <Card title="AMS options" icon={Layers3}><AmsActions /></Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Calibration />
        <Card title="Wi-Fi and network" icon={Wifi}><NetworkFacts /></Card>
        <Card title="Device" icon={Smartphone}><DeviceFacts /></Card>
        <Card title="Elsewhere in A1 Studio" icon={ListChecks}>
          <ul className="space-y-1 text-[13px]">{LINKS.map(([to, label]) => <li key={to}><Link className="text-accent hover:underline" to={to}>{label}</Link></li>)}</ul>
        </Card>
      </div>
      <Card title="What is not here" icon={Lock}>
        <ul className="divide-rows text-[13px]">
          {[...SCREEN_ONLY, ['Slicing: layers, infill, supports, calibration towers', 'Use Bambu Studio or OrcaSlicer, then upload the sliced file.'] as const].map(([name, why]) => <li key={name} className="flex flex-wrap justify-between gap-x-4 py-1.5"><b className="font-medium">{name}</b><span className="text-muted">{why}</span></li>)}
        </ul>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Box size={13} aria-hidden />This list may not be complete: Bambu's screen guide could not be read when it was made.</p>
      </Card>
    </Page>
  );
}
