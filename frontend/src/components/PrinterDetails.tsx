import { value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { Card } from './ui';

const yes = (v: boolean | null | undefined) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');

/** Every reading the printer sends. Unknown values stay unknown, never zero. */
export function PrinterDetails() {
  const { live } = useStore();
  const status = live.status;
  const t = status?.connected ? status.telemetry : null;
  const rows: [string, string][] = [
    ['Connection', status?.connected ? status.via.name : 'Not connected'],
    ['Simulated', yes(status?.simulated)],
    ['State', value(t?.gcode_state)], ['Stage', value(t?.stage)], ['Job', value(t?.job_name)],
    ['Progress', value(t?.progress, '%')], ['Layer', `${value(t?.layer)} / ${value(t?.total_layers)}`],
    ['Time left', value(t?.remaining_min, ' min')],
    ['Nozzle', `${value(t?.nozzle_temp, '°')} / ${value(t?.nozzle_target, '°')}`],
    ['Bed', `${value(t?.bed_temp, '°')} / ${value(t?.bed_target, '°')}`],
    ['Part fan', value(t?.part_fan, '%')], ['Hotend fan', value(t?.hotend_fan, '%')],
    ['Speed mode', value(t?.speed_name)], ['Speed', value(t?.speed_percent, '%')],
    ['Light on', yes(t?.light_on)],
    ['Nozzle size', value(t?.nozzle_diameter, ' mm')], ['Nozzle type', value(t?.nozzle_type)],
    ['X homed', yes(t?.homed?.x)], ['Y homed', yes(t?.homed?.y)], ['Z homed', yes(t?.homed?.z)],
    ['Active tray', value(t?.active_tray)], ['Spools seen', t ? String(t.trays.length) : '—'],
    ['microSD card', yes(t?.sdcard)], ['Developer Mode', yes(t?.developer_mode)],
    ['Wi-Fi signal', value(t?.wifi_signal)], ['Firmware', value(t?.firmware)],
    ['Errors', t ? t.errors.map((e) => e.code).join(', ') || 'None' : '—'],
    ['Last report', t?.updated_at ? when(t.updated_at) : '—'],
  ];
  return (
    <Card title="Everything the printer reports">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] sm:grid-cols-3 xl:grid-cols-4">
        {rows.map(([label, text]) => (
          <div key={label} className="min-w-0"><dt className="label">{label}</dt><dd className="truncate font-semibold tabular-nums" title={text}>{text}</dd></div>
        ))}
      </dl>
    </Card>
  );
}
