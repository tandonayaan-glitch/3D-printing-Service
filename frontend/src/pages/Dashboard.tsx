import { Flame, Fan, Gauge, Thermometer, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CameraView, Card, Page, PlateBanner, Progress, Ring, Stat } from '../components/ui';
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
    <Page title="Dashboard">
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
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Card title="Current print">
            {t?.busy ? (
              <div className="flex flex-wrap items-center gap-6">
                <Ring percent={t.progress ?? 0} label="Progress" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-semibold">{t.job_name ?? 'Unnamed job'}</div>
                  <div className="mb-4 text-sm text-accent">{t.stage ?? t.gcode_state}</div>
                  <Progress percent={t.progress ?? 0} />
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div className="tile"><Stat label="Layer" value={value(t.layer)} sub={`of ${t.total_layers ?? '—'}`} /></div>
                    <div className="tile"><Stat label="Remaining" value={t.remaining_min === null ? '—' : duration(t.remaining_min * 60)} /></div>
                    <div className="tile"><Stat label="Filament" value={t.trays.find((x) => x.id === t.active_tray)?.material ?? '—'} /></div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-6">
                <Ring percent={0} label="Idle" />
                <div>
                  <div className="text-lg font-semibold">{status?.connected ? 'Ready when you are' : 'Not connected'}</div>
                  <p className="mb-3 text-sm text-muted">{status?.connected ? `Printer state: ${t?.gcode_state ?? 'not reported'}` : 'Check the connection page.'}</p>
                  <Link className="btn-primary" to={status?.connected ? '/upload' : '/connectivity'}>{status?.connected ? 'Upload a sliced file' : 'Connectivity'}</Link>
                </div>
              </div>
            )}
          </Card>
          <Card title="Camera"><CameraView /></Card>
        </div>
        <div className="space-y-5">
          <Card title="Queue" actions={<Link className="btn" to="/queue">Open</Link>}>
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
          <Card title="Printer">
            <div className="grid grid-cols-2 gap-4">
              <Stat label="Nozzle size" value={value(t?.nozzle_diameter, ' mm')} sub={t?.nozzle_type?.replace('_', ' ')} />
              <Stat label="Light" value={t?.light_on === true ? 'On' : t?.light_on === false ? 'Off' : '—'} />
              <Stat label="Wi-Fi" value={<span className="text-lg">{value(t?.wifi_signal)}</span>} />
              <Stat label="Firmware" value={<span className="text-sm">{value(t?.firmware)}</span>} />
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
