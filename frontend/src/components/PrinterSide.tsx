import { useStore } from '../lib/store';
import { value } from '../lib/format';
import { PrinterArt } from './PrinterArt';
import { Badge } from './ui';

/** The printer at a glance, kept beside the control pages. */
export function PrinterSide() {
  const { live } = useStore();
  const status = live.status;
  const t = status?.telemetry;
  const online = !!status?.connected;
  return (
    <aside className="card h-fit xl:sticky xl:top-[4.5rem]" aria-label="Printer at a glance">
      <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">Bambu Lab A1</span>
        <Badge tone={online ? 'good' : 'neutral'}>{online ? t?.gcode_state ?? 'Connected' : 'Offline'}</Badge></div>
      <PrinterArt t={t} online={online} className="mx-auto my-2 w-full max-w-72" />
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line pt-3 text-[13px]">
        {([['Nozzle', `${value(t?.nozzle_temp, '°')} / ${value(t?.nozzle_target, '°')}`], ['Bed', `${value(t?.bed_temp, '°')} / ${value(t?.bed_target, '°')}`],
          ['Part fan', value(t?.part_fan, '%')], ['Speed', t?.speed_name ?? value(t?.speed_percent, '%')], ['Light', t?.light_on === true ? 'On' : t?.light_on === false ? 'Off' : '—'], ['Nozzle size', value(t?.nozzle_diameter, ' mm')]] as const).map(([k, v]) => (
          <div key={k}><dt className="label">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
        ))}
      </dl>
    </aside>
  );
}

export const PrinterLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]"><div className="min-w-0 space-y-4">{children}</div><PrinterSide /></div>
);
