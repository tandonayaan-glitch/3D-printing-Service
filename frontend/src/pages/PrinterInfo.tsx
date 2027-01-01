import { Activity, Camera, Gamepad2, Layers3, Lock, SlidersHorizontal, Smartphone, Thermometer, Wifi } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AmsActions } from '../components/AmsActions';
import { DeviceFacts, NetworkFacts, SCREEN_ONLY } from '../components/PrinterFacts';
import { Calibration, CAMERA_OPTIONS, OptionRows, PRINT_OPTIONS } from '../components/PrinterOptions';
import { Card, Disconnected, Page, Unavailable } from '../components/ui';
import { duration, value, jobName } from '../lib/format';
import { useStore } from '../lib/store';

function ScreenOnly() {
  return (
    <Card title="Only on the printer itself" icon={Lock}>
      <ul className="divide-rows text-[13px]">
        {SCREEN_ONLY.map(([what, why]) => <li key={what} className="py-1.5"><b className="block font-medium">{what}</b><span className="text-xs text-muted">{why}</span></li>)}
      </ul>
    </Card>
  );
}

export function Network() {
  return (
    <Page title="Wi-Fi and device" description="How the printer is connected and what is inside it.">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Wi-Fi and network" icon={Wifi}><NetworkFacts /></Card>
        <Card title="Device" icon={Smartphone}><DeviceFacts /></Card>
      </div>
      <ScreenOnly />
    </Page>
  );
}

export function PrintOptions() {
  return (
    <Page title="Print options" description="The switches from the printer's settings menu.">
      <Disconnected />
      <Unavailable names={['print_options']} />
      <p className="tile text-[13px] text-muted">Nothing here has been tried on a real A1. The printer does not report which way a switch is set, so check its screen after changing one.</p>
      <Card title="Print options" icon={SlidersHorizontal}><OptionRows options={PRINT_OPTIONS} /></Card>
    </Page>
  );
}

export function AmsOptions() {
  return (
    <Page title="AMS options" description="Retry a filament step, auto refill and when the AMS reads spools.">
      <Disconnected />
      <Unavailable names={['filament_change', 'print_options']} />
      <Card title="AMS options" icon={Layers3}><AmsActions /></Card>
      <p className="text-[13px]"><Link className="text-accent hover:underline" to="/ams">Slot colours and materials, load and unload</Link></p>
    </Page>
  );
}

export function CalibrationPage() {
  return (
    <Page title="Calibration" description="Bed levelling, vibration compensation and motor noise.">
      <Disconnected />
      <Unavailable names={['calibration']} />
      <Calibration />
    </Page>
  );
}

export function CameraOptions() {
  return (
    <Page title="Camera settings" description="Timelapse and recording on the printer.">
      <Disconnected />
      <Unavailable names={['print_options']} />
      <Card title="Camera" icon={Camera}><OptionRows options={CAMERA_OPTIONS} /></Card>
      <p className="text-[13px]"><Link className="text-accent hover:underline" to="/live">Watch the live view</Link></p>
    </Page>
  );
}

type Rows = [string, string][];
function Readings({ title, icon, rows }: { title: string; icon: typeof Activity; rows: Rows }) {
  return (
    <Card title={title} icon={icon}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all tabular-nums">{v}</dd></div>)}
      </dl>
    </Card>
  );
}

const yes = (v: boolean | null | undefined, on = 'yes', off = 'no') => (v == null ? '—' : v ? on : off);
const words = (id: string) => id.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

export function AllReadings() {
  const { live } = useStore();
  const status = live.status;
  const t = status?.telemetry;
  if (!status || !t) return <Page title="All readings"><Disconnected /></Page>;
  const homed = t.homed ? (['x', 'y', 'z'] as const).map((a) => `${a.toUpperCase()} ${t.homed![a] ? 'yes' : 'no'}`).join(', ') : '—';
  return (
    <Page title="All readings" description="Every value the printer reports, and what can be controlled right now.">
      <Disconnected />
      <div className="grid gap-4 md:grid-cols-2">
        <Readings title="Print" icon={Activity} rows={[
          ['State', value(t.gcode_state)], ['Stage', value(t.stage)], ['Job', t.job_name ? jobName(t.job_name) : '—'], ['Progress', value(t.progress, '%')],
          ['Layer', `${value(t.layer)} of ${value(t.total_layers)}`], ['Time left', t.remaining_min == null ? '—' : duration(t.remaining_min * 60)],
          ['Speed mode', value(t.speed_name)], ['Speed', value(t.speed_percent, '%')], ['Skipped objects', t.skipped_objects.join(', ') || 'none'],
          ['Plate confirmed clear', yes(live.plate_clear)],
        ]} />
        <Readings title="Heat, fans and motion" icon={Thermometer} rows={[
          ['Nozzle', `${value(t.nozzle_temp, ' °C')} (target ${value(t.nozzle_target, ' °C')})`],
          ['Bed', `${value(t.bed_temp, ' °C')} (target ${value(t.bed_target, ' °C')})`],
          ['Part fan', value(t.part_fan, '%')], ['Hotend fan', value(t.hotend_fan, '%')], ['Light', yes(t.light_on, 'on', 'off')], ['Homed', homed],
          ['Nozzle size', value(t.nozzle_diameter, ' mm')], ['Nozzle type', value(t.nozzle_type)],
        ]} />
        <Readings title="AMS and filament" icon={Smartphone} rows={t.trays.map((x) => [
          `${x.id === 254 ? 'External spool' : `Slot ${(x.id % 4) + 1}`}${t.active_tray === x.id ? ' (loaded)' : ''}`,
          x.material ? `${x.material}${x.remain == null ? '' : `, ${x.remain}% left`}` : 'empty',
        ])} />
        <Readings title="Errors" icon={Lock} rows={t.errors.length ? t.errors.map((e) => [e.kind, e.code]) : [['Errors', 'none']]} />
      </div>
      <Card title="What can be controlled right now" icon={Gamepad2}>
        <ul className="divide-rows text-[13px]">
          {Object.entries(status.capabilities).map(([id, c]) => (
            <li key={id} className="flex flex-wrap justify-between gap-x-4 py-1.5"><b className="font-medium">{words(id)}</b><span className={c.available ? 'text-muted' : 'text-warning'}>{c.available ? 'yes' : c.reason ?? 'no'}</span></li>
          ))}
        </ul>
      </Card>
      <ScreenOnly />
    </Page>
  );
}
