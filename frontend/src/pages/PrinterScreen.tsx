import { Box, Camera, Layers3, ListChecks, Lock, SlidersHorizontal, Smartphone, Wifi } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AmsActions } from '../components/AmsActions';
import { Calibration, CAMERA_OPTIONS, OptionRows, PRINT_OPTIONS } from '../components/PrinterOptions';
import { Card, Disconnected, Page, Unavailable } from '../components/ui';
import { value } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Diag { firmware: string | null; developer_mode: boolean | null; wifi_signal: string | null; sdcard: boolean | null; modules: { name: string; sw_ver: string }[] }
const onOff = (v: boolean | null | undefined, yes: string, no: string) => (v == null ? 'unknown' : v ? yes : no);

/** Things no command exists for (or that the A1 ignores): they stay on the touchscreen. */
const SCREEN_ONLY = [
  ['Join or change a Wi-Fi network', 'No command for it in any source checked.'],
  ['LAN Only Mode, Developer Mode, access code', 'The printer must be set up on its screen before an app can connect.'],
  ['Firmware update', 'Left out on purpose: a failed update can brick the printer.'],
  ['Language, screen brightness and sleep', 'No command for it in any source checked.'],
  ['Bambu account sign-in, factory reset', 'No command for it in any source checked.'],
  ['Nozzle size and type', 'The A1 does not accept it over the network; record it on the Nozzles page.'],
] as const;

const LINKS = [['/control', 'Temperatures, fan, light and speed'], ['/movement', 'Move and home'], ['/filament', 'Extrude, load and unload'],
  ['/ams', 'Slot colours and materials'], ['/nozzles', 'Nozzles'], ['/maintenance', 'Maintenance'], ['/settings', 'Printer connection and SD card files']] as const;

export default function PrinterScreen() {
  const { live } = useStore();
  const diag = useData<Diag>('/printer/diagnostics', 5000).data;
  const config = useData<{ host: string; serial: string; simulator: boolean }>('/printer/config').data;
  const network = [
    ['Connection', live.status?.connected ? (live.status.simulated ? 'Simulator' : 'Connected') : 'Not connected'],
    ['Wi-Fi signal', value(diag?.wifi_signal)],
    ['IP address', value(config?.simulator ? null : config?.host)],
    ['Serial number', value(config?.simulator ? null : config?.serial)],
    ['Developer Mode', onOff(diag?.developer_mode, 'on', 'off')],
  ];
  const device = [
    ['Firmware', value(diag?.firmware)],
    ['microSD card', onOff(diag?.sdcard, 'present', 'missing')],
    ...(diag?.modules.map((m) => [m.name, m.sw_ver]) ?? []),
  ];
  const facts = (rows: string[][]) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all">{v}</dd></div>)}
    </dl>
  );
  return (
    <Page title="Printer screen" description="The options on the A1's touchscreen, and which of them work from here.">
      <Disconnected />
      <Unavailable names={['print_options', 'calibration', 'filament_change']} />
      <p className="tile text-[13px] text-muted">None of these switches has been tried on a real A1. After changing one, check it on the printer's screen.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Print options" icon={SlidersHorizontal}><OptionRows options={PRINT_OPTIONS} /></Card>
        <Card title="Camera" icon={Camera}><OptionRows options={CAMERA_OPTIONS} /></Card>
      </div>
      <Card title="AMS options" icon={Layers3}><AmsActions /></Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Calibration />
        <Card title="Wi-Fi and network" icon={Wifi}>{facts(network)}</Card>
        <Card title="Device" icon={Smartphone}>{facts(device)}</Card>
        <Card title="Elsewhere in A1 Studio" icon={ListChecks}>
          <ul className="space-y-1 text-[13px]">{LINKS.map(([to, label]) => <li key={to}><Link className="text-accent hover:underline" to={to}>{label}</Link></li>)}</ul>
        </Card>
      </div>
      <Card title="Only on the printer's own screen" icon={Lock}>
        <ul className="divide-rows text-[13px]">
          {SCREEN_ONLY.map(([name, why]) => <li key={name} className="flex flex-wrap justify-between gap-x-4 py-1.5"><b className="font-medium">{name}</b><span className="text-muted">{why}</span></li>)}
        </ul>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Box size={13} aria-hidden />This list may not be complete: Bambu's screen guide could not be read when it was made.</p>
      </Card>
    </Page>
  );
}
