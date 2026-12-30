import { Flame, Fan, Gauge, Thermometer, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Spool } from '../studio/Spool';
import { CameraView, Card, Page, PlateBanner, Ring, Stat } from '../components/ui';
import { duration, value } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Queue } from '../lib/types';

function Gadget({ icon: Icon, label, reading, sub, fill, tint }: { icon: LucideIcon; label: string; reading: string; sub: string; fill: number; tint: string }) {
  return (
    <div className="card !p-4">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        <span className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}><Icon size={17} aria-hidden /></span>
      </div>
      <div className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{reading}</div>
      <div className="text-xs text-muted">{sub}</div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, fill)}%`, background: tint }} />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { live } = useStore();
  const queue = useData<Queue>('/queue', 10000);
  const status = live.status;
  if (status && !status.configured) {
    return (
      <Page title="Dashboard">
        <Card title="Get started">
          <p className="mb-4 text-sm text-muted">Connect your A1 over the local network, or try the simulator first.</p>
          <Link className="btn-primary" to="/settings">Set up printer</Link>
        </Card>
      </Page>
    );
  }
  const t = status?.telemetry;
  const next = queue.data?.items.find((i) => i.id === queue.data?.next);
  const pending = queue.data?.items.filter((i) => i.state !== 'done') ?? [];
  return (
    // On wide screens everything fits the window; smaller screens scroll.
    <div className="flex w-full flex-col gap-4 xl:h-[calc(100dvh-7.25rem)] xl:min-h-[640px]">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <PlateBanner />
      {status && !status.connected && status.error && <div className="card !border-red-500 text-sm">{status.error}</div>}
      {t?.errors.map((e) => (
        <div key={e.code} className="card !border-red-500 text-sm">
          Printer error <b>{e.code}</b>{e.url && <> · <a className="underline" href={e.url} target="_blank" rel="noreferrer">look it up</a></>}
        </div>
      ))}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Gadget icon={Flame} label="Nozzle" reading={value(t?.nozzle_temp, '°')} sub={`target ${value(t?.nozzle_target, '°C')}`} fill={((t?.nozzle_temp ?? 0) / 300) * 100} tint="var(--series-2)" />
        <Gadget icon={Thermometer} label="Bed" reading={value(t?.bed_temp, '°')} sub={`target ${value(t?.bed_target, '°C')}`} fill={t?.bed_temp ?? 0} tint="var(--series-1)" />
        <Gadget icon={Fan} label="Part fan" reading={value(t?.part_fan, '%')} sub={`hotend fan ${value(t?.hotend_fan, '%')}`} fill={t?.part_fan ?? 0} tint="var(--series-3)" />
        <Gadget icon={Gauge} label="Speed" reading={value(t?.speed_percent, '%')} sub={t?.speed_name ?? 'mode not reported'} fill={((t?.speed_percent ?? 0) / 166) * 100} tint="#8b5cf6" />
      </div>
      <div className="grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,0.8fr)]">
        <div className="flex flex-col gap-4 xl:min-h-0 xl:overflow-auto">
          <Card title="Current print" className="xl:shrink-0">
            {t?.busy ? (
              <div className="space-y-3">
                <div className="flex items-center gap-4">
                  <Ring percent={t.progress ?? 0} label="Progress" />
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-lg font-semibold leading-tight">{t.job_name?.replaceAll('_', ' ') ?? 'Unnamed job'}</div>
                    <div className="text-sm text-accent">{t.stage ?? t.gcode_state}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {([['Layer', `${value(t.layer)} / ${t.total_layers ?? '—'}`],
                    ['Remaining', t.remaining_min === null ? '—' : duration(t.remaining_min * 60)],
                    ['Filament', t.trays.find((x) => x.id === t.active_tray)?.material ?? '—']] as const).map(([label, reading]) => (
                    <div key={label} className="tile !px-2 !py-2.5">
                      <div className="label">{label}</div>
                      <div className="whitespace-nowrap text-base font-semibold tabular-nums">{reading}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <Ring percent={0} label="Idle" />
                <div>
                  <div className="text-lg font-semibold">{status?.connected ? 'Ready when you are' : 'Not connected'}</div>
                  <p className="mb-3 text-sm text-muted">{status?.connected ? `Printer state: ${t?.gcode_state ?? 'not reported'}` : 'Check the connection page.'}</p>
                  <Link className="btn-primary" to={status?.connected ? '/upload' : '/connectivity'}>{status?.connected ? 'Upload a sliced file' : 'Connectivity'}</Link>
                </div>
              </div>
            )}
          </Card>
          <Card title="Printer" className="xl:shrink-0">
            <div className="grid grid-cols-2 gap-4">
              <Stat label="Nozzle size" value={value(t?.nozzle_diameter, ' mm')} sub={t?.nozzle_type?.replace('_', ' ')} />
              <Stat label="Light" value={t?.light_on === true ? 'On' : t?.light_on === false ? 'Off' : '—'} />
              <Stat label="Wi-Fi" value={<span className="text-lg">{value(t?.wifi_signal)}</span>} />
              <Stat label="Firmware" value={<span className="text-sm">{value(t?.firmware)}</span>} />
            </div>
          </Card>
        </div>
        <Card title="Camera" className="flex flex-col xl:min-h-0 [&>div]:flex-1"><CameraView fill /></Card>
        <div className="flex flex-col gap-4 xl:min-h-0">
          <Card title="Queue" className="xl:min-h-0 xl:flex-1 xl:overflow-auto" actions={<Link className="btn" to="/queue">Open</Link>}>
            <Stat label="Status" value={queue.data?.paused ? 'Paused' : 'Running'} sub={queue.data?.reason ?? undefined} />
            <p className="mt-3 text-sm">Next: {next ? next.file_name : 'nothing queued'}</p>
            <ul className="mt-3 space-y-2">
              {pending.slice(0, 5).map((i) => (
                <li key={i.id} className="tile !p-3 text-sm">
                  <div className="truncate font-medium">{i.file_name}</div>
                  <div className="text-xs text-muted">{i.state} · {i.copies === null ? 'repeats forever' : `${i.completed} of ${i.copies} done`}</div>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Filament" className="xl:shrink-0" actions={<Link className="btn" to="/colour">Colours</Link>}>
            <div className="flex flex-wrap justify-around gap-2">
              {t?.trays.map((tray) => (
                <div key={tray.id} className="text-center">
                  <Spool color={tray.color} size={48} />
                  <div className="text-[11px] text-muted">{tray.id === 254 ? 'Ext' : tray.id + 1} · {tray.material ?? '—'}</div>
                </div>
              ))}
              {!t?.trays.length && <span className="text-sm text-muted">Nothing reported.</span>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
