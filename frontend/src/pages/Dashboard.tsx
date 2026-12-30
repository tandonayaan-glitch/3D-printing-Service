import { Link } from 'react-router-dom';
import { CameraView, Card, Page, PlateBanner, Progress, Stat } from '../components/ui';
import { duration, value } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Queue } from '../lib/types';

export default function Dashboard() {
  const { live } = useStore();
  const queue = useData<Queue>('/queue', 10000);
  const status = live.status;
  if (status && !status.configured) {
    return (
      <Page title="Dashboard">
        <Card title="Get started">
          <p className="mb-3 text-sm">Connect your A1 over the local network, or try the simulator first.</p>
          <Link className="btn-primary" to="/settings">Set up printer</Link>
        </Card>
      </Page>
    );
  }
  const t = status?.telemetry;
  const next = queue.data?.items.find((i) => i.id === queue.data?.next);
  return (
    <Page title="Dashboard">
      <PlateBanner />
      {status && !status.connected && status.error && <div className="card !border-red-500 text-sm">{status.error}</div>}
      {t?.errors.map((e) => (
        <div key={e.code} className="card !border-red-500 text-sm">
          Printer error <b>{e.code}</b>{e.url && <> · <a className="underline" href={e.url} target="_blank" rel="noreferrer">look it up</a></>}
        </div>
      ))}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Current print">
          {t?.busy ? (
            <>
              <div className="truncate font-medium">{t.job_name ?? 'Unnamed job'}</div>
              <div className="mb-2 text-sm text-muted">{t.stage ?? t.gcode_state}</div>
              <Progress percent={t.progress ?? 0} />
              <div className="mt-3 grid grid-cols-3 gap-3">
                <Stat label="Progress" value={value(t.progress, '%')} />
                <Stat label="Layer" value={value(t.layer)} sub={`of ${t.total_layers ?? '—'}`} />
                <Stat label="Remaining" value={t.remaining_min === null ? '—' : duration(t.remaining_min * 60)} />
              </div>
            </>
          ) : <p className="text-sm text-muted">{status?.connected ? `Idle (${t?.gcode_state ?? 'state not reported'})` : 'Not connected'}</p>}
        </Card>
        <Card title="Printer">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Nozzle" value={value(t?.nozzle_temp, '°C')} sub={`target ${value(t?.nozzle_target, '°C')}`} />
            <Stat label="Bed" value={value(t?.bed_temp, '°C')} sub={`target ${value(t?.bed_target, '°C')}`} />
            <Stat label="Part fan" value={value(t?.part_fan, '%')} sub={`hotend fan ${value(t?.hotend_fan, '%')}`} />
            <Stat label="Nozzle size" value={value(t?.nozzle_diameter, ' mm')} sub={t?.nozzle_type?.replace('_', ' ')} />
            <Stat label="Speed" value={t?.speed_name ?? '—'} sub={value(t?.speed_percent, '%')} />
            <Stat label="Filament" value={t?.trays.find((x) => x.id === t.active_tray)?.material ?? '—'} />
          </div>
        </Card>
        <Card title="Camera"><CameraView /></Card>
        <Card title="Queue" actions={<Link className="btn" to="/queue">Open</Link>}>
          <Stat label="Status" value={queue.data?.paused ? 'Paused' : 'Running'} sub={queue.data?.reason ?? undefined} />
          <p className="mt-3 text-sm">Next: {next ? next.file_name : 'nothing queued'}</p>
        </Card>
      </div>
    </Page>
  );
}
