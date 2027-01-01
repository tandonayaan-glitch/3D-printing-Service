import { value } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Diag { firmware: string | null; developer_mode: boolean | null; wifi_signal: string | null; sdcard: boolean | null; modules: { name: string; sw_ver: string }[] }
const onOff = (v: boolean | null | undefined, yes: string, no: string) => (v == null ? 'unknown' : v ? yes : no);

/** Things no command exists for (or that are left out on purpose): they stay on the touchscreen. */
export const SCREEN_ONLY = [
  ['Join or change a Wi-Fi network', 'No command for it in any source checked.'],
  ['LAN Only Mode, Developer Mode, access code', 'The printer must be set up on its screen before an app can connect.'],
  ['Firmware update', 'Left out on purpose: a failed update can brick the printer.'],
  ['Language, screen brightness and sleep', 'No command for it in any source checked.'],
  ['Bambu account sign-in, factory reset', 'No command for it in any source checked.'],
  ['Nozzle size and type', 'The A1 does not accept it over the network; record it on the Nozzles page.'],
] as const;

function Facts({ rows }: { rows: string[][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all">{v}</dd></div>)}
    </dl>
  );
}

export function NetworkFacts() {
  const { live } = useStore();
  const diag = useData<Diag>('/printer/diagnostics', 5000).data;
  const config = useData<{ host: string; serial: string; simulator: boolean }>('/printer/config').data;
  return <Facts rows={[
    ['Connection', live.status?.connected ? (live.status.simulated ? 'Simulator' : 'Connected') : 'Not connected'],
    ['Wi-Fi signal', value(diag?.wifi_signal)],
    ['IP address', value(config?.simulator ? null : config?.host)],
    ['Serial number', value(config?.simulator ? null : config?.serial)],
    ['Developer Mode', onOff(diag?.developer_mode, 'on', 'off')],
  ]} />;
}

export function DeviceFacts() {
  const diag = useData<Diag>('/printer/diagnostics', 5000).data;
  return <Facts rows={[
    ['Model', 'Bambu Lab A1'],
    ['Firmware', value(diag?.firmware)],
    ['microSD card', onOff(diag?.sdcard, 'present', 'missing')],
    ...(diag?.modules.map((m) => [m.name, m.sw_ver]) ?? []),
  ]} />;
}
