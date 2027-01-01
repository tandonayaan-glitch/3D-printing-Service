import { ArrowUpRight, Cable, Check, CircleStop, Fan, FlaskConical, Flame, Gauge, Layers, ListOrdered, Pause, Play, Printer, Thermometer, Upload, X, type LucideIcon, ChevronDown } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkline } from '../components/charts';
import { A1Screen } from '../components/A1Screen';
import { DashboardTiles } from '../components/DashboardTiles';
import { Printer3D } from '../components/Printer3D';
import { PrintPlayer } from '../components/PrintPlayer';
import { QuickActions } from '../components/QuickActions';
import { Shortcuts } from '../components/Shortcuts';
import { Badge, CameraView, Callout, Card, Empty, Page, PlateBanner, Progress, Skeleton, useCan } from '../components/ui';
import { duration, jobName, value, when } from '../lib/format';
import type { PreviewState } from '../lib/playback';
import { useStore } from '../lib/store';
import type { AppEvent, PrintRecord, Queue, Telemetry } from '../lib/types';
import { stored, write } from '../lib/theme';
import { useData } from '../lib/useData';
import { Spool } from '../studio/Spool';

interface Sample { nozzle: number; bed: number }

const open = (to: string, label: string) => <Link className="btn-ghost !h-7 !px-2 text-xs" to={to}>{label}<ArrowUpRight size={13} aria-hidden /></Link>;

function Heater({ icon: Icon, label, actual, target, color, trend }: { icon: LucideIcon; label: string; actual: number | null; target: number | null; color: string; trend: number[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs text-muted"><Icon size={13} style={{ color }} aria-hidden />{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
        <span className="text-[26px] font-semibold leading-8 tracking-[-0.03em]">{value(actual, '°')}</span>
        <span className="text-xs text-muted">/ {value(target, '°')}</span>
      </div>
      <Sparkline values={trend} color={color} label={`${label} over the last 15 minutes`} />
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0"><div className="label">{label}</div><div className="truncate text-[15px] font-semibold tabular-nums">{children}</div></div>
);

function Hero({ t, waiting }: { t: Telemetry; waiting: number }) {
  const { live, act } = useStore();
  const can = useCan();
  const online = !!live.status?.connected;
  const busy = t.busy && online;
  // Counted from the last report.
  const [opened] = useState(() => Date.now());
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const finish = busy && t.remaining_min !== null ? new Date((t.updated_at ? t.updated_at * 1000 : opened) + t.remaining_min * 60000) : null;
  const headline = !online ? 'Offline' : t.gcode_state === 'RUNNING' ? 'Printing' : t.gcode_state === 'PAUSE' ? 'Paused'
    : t.gcode_state === 'PREPARE' ? 'Preparing' : t.gcode_state === 'FINISH' ? 'Finished' : t.gcode_state === 'FAILED' ? 'Stopped' : 'Ready';
  const tone = !online ? 'neutral' : t.gcode_state === 'PAUSE' ? 'warning' : t.gcode_state === 'FAILED' ? 'critical' : 'good';
  const control = (path: string, body: Record<string, unknown> = {}) => act(path, body, { success: 'Accepted by printer', idempotent: true });
  const loaded = t.trays.find((x) => x.id === t.active_tray);
  return (
    <Card className="overflow-hidden !p-0">
      <div className="grid gap-x-6 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
        <div className="relative flex flex-col items-center justify-center border-t border-line bg-panel-2/60 p-4 lg:border-t-0 lg:border-r">
          <Printer3D t={t} online={online} preview={preview} className="w-full max-w-md" />
          <PrintPlayer onChange={setPreview} />
          <span className="absolute left-3 top-3 text-xs font-medium text-muted">Bambu Lab A1</span>
        </div>
        <div className="order-first flex min-w-0 flex-col gap-4 p-4 lg:order-none lg:pl-0 lg:pr-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <Badge tone={tone}><i className="h-1.5 w-1.5 rounded-full bg-current" />{headline}</Badge>
              <h2 className="mt-2 break-words text-2xl font-semibold leading-tight tracking-[-0.025em]">
                {busy ? jobName(t.job_name) : !online ? 'Printer not connected' : 'Ready for the next print'}
              </h2>
              <p className="text-[13px] text-muted">{busy ? t.stage ?? t.gcode_state : !online ? live.status?.error ?? 'Check the connection.' : `Printer reports ${t.gcode_state ?? 'no state'}`}</p>
            </div>
            {busy && <div className="text-right"><div className="text-[40px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{Math.floor(t.progress ?? 0)}<span className="text-xl text-muted">%</span></div></div>}
          </div>
          {busy ? (
            <>
              <Progress percent={t.progress ?? 0} />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label="Time left">{t.remaining_min === null ? '—' : duration(t.remaining_min * 60)}</Fact>
                <Fact label="Finishes about">{finish ? finish.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</Fact>
                <Fact label="Layer">{value(t.layer)} <span className="font-normal text-muted">/ {t.total_layers ?? '—'}</span></Fact>
                <Fact label="Speed">{t.speed_name ?? value(t.speed_percent, '%')}</Fact>
              </div>
            </>
          ) : online ? (
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-panel-2 p-3">
              <Fact label="Nozzle">{value(t.nozzle_temp, '°')}</Fact>
              <Fact label="Bed">{value(t.bed_temp, '°')}</Fact>
              <Fact label="Filament loaded">{loaded ? <span className="flex items-center gap-1.5"><i className="h-3 w-3 shrink-0 rounded-full border border-line-strong" style={{ background: loaded.color ?? 'transparent' }} />{loaded.material ?? 'Unknown'}</span> : 'None'}</Fact>
              <Fact label="In the queue">{waiting ? `${waiting} job${waiting === 1 ? '' : 's'}` : 'Empty'}</Fact>
            </div>
          ) : (
            <p className="text-[13px] text-muted">Live readings and controls appear once the printer answers.</p>
          )}
          <div className="mt-auto flex flex-wrap gap-2">
            {busy && t.gcode_state === 'PAUSE'
              ? <button className="btn-primary" disabled={!can('print_control')} onClick={() => control('/control/resume')}><Play size={14} aria-hidden />Resume</button>
              : busy && <button className="btn" disabled={!can('print_control') || t.gcode_state !== 'RUNNING'} onClick={() => control('/control/pause')}><Pause size={14} aria-hidden />Pause</button>}
            {busy && <button className="btn-danger" disabled={!can('print_control')} onClick={() => control('/control/stop')}><CircleStop size={14} aria-hidden />Stop</button>}
            {!busy && online && <><Link className="btn-primary" to="/upload"><Upload size={14} aria-hidden />Upload a file</Link><Link className="btn" to="/library"><Printer size={14} aria-hidden />Print from library</Link></>}
            {!online && <Link className="btn-primary" to="/connectivity"><Cable size={14} aria-hidden />Connectivity</Link>}
            <Link className="btn-ghost" to="/control">All controls</Link>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Shown until a printer (or the simulator) is set up. No readings are invented. */
function Welcome() {
  const { act } = useStore();
  return (
    <Page title="Welcome to A1 Studio" description="No printer is set up yet.">
      <Card className="overflow-hidden">
        <div className="grid items-center gap-6 lg:grid-cols-2">
          <Printer3D t={null} online={false} className="mx-auto w-full max-w-md" />
          <div className="space-y-4 text-[13px]">
            <ol className="list-decimal space-y-1.5 pl-5 text-muted">
              <li>On the A1 screen turn on <b>LAN Only Mode</b>, then <b>Developer Mode</b>.</li>
              <li>Press <b>Set up my printer</b>, then <b>Find my printer</b>. It fills in the address and serial number.</li>
              <li>Type the access code shown on the printer screen, and save.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <Link className="btn-primary" to="/settings"><Cable size={14} aria-hidden />Set up my printer</Link>
              <button className="btn" onClick={() => act('/printer/simulator', {}, { success: 'Simulator connected' })}><FlaskConical size={14} aria-hidden />Start simulator</button>
            </div>
            <p className="text-muted">No printer handy? The simulator lets you try every button safely.</p>
          </div>
        </div>
      </Card>
    </Page>
  );
}

export default function Dashboard() {
  const { live } = useStore();
  const queue = useData<Queue>('/queue', 10000);
  const history = useData<PrintRecord[]>('/history?limit=6', 15000);
  const events = useData<AppEvent[]>('/events');
  const temps = useData<Sample[]>('/temperatures?minutes=15', 5000);
  const status = live.status;
  const [more, setMore] = useState(() => !!stored('dashboard-more'));
  if (!status) return <Page title="Dashboard"><Skeleton className="h-64" /><div className="grid gap-4 md:grid-cols-3"><Skeleton /><Skeleton /><Skeleton /></div></Page>;

  if (!status.configured) return <Welcome />;
  const t = status.telemetry;
  const nozzleTrend = (temps.data ?? []).slice(-90).map((r) => r.nozzle);
  const bedTrend = (temps.data ?? []).slice(-90).map((r) => r.bed);
  const pending = queue.data?.items.filter((i) => i.state !== 'done') ?? [];

  return (
    <Page title="Dashboard" description={status.simulated ? 'Simulated printer' : `Connected through ${status.via.name}`}>
      <PlateBanner />
      <Shortcuts />
      {status.telemetry.errors.map((e) => (
        <Callout key={e.code} tone="critical" title={`Printer error ${e.code}`} actions={e.url && !status.simulated ? <a className="btn" href={e.url} target="_blank" rel="noreferrer">Look it up</a> : undefined}>
          Check the printer's screen for details before resuming.
        </Callout>
      ))}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Hero t={t} waiting={queue.data?.items.filter((i) => i.state !== 'done').length ?? 0} />
        <Card title="Camera" actions={open('/monitoring', 'Monitoring')} className="flex flex-col [&>div]:flex-1">
          <CameraView fill />
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Temperatures" icon={Thermometer} actions={open('/control', 'Set')}>
          <div className="grid grid-cols-2 gap-4">
            <Heater icon={Flame} label="Nozzle" actual={t.nozzle_temp} target={t.nozzle_target} color="var(--series-2)" trend={nozzleTrend} />
            <Heater icon={Thermometer} label="Bed" actual={t.bed_temp} target={t.bed_target} color="var(--series-1)" trend={bedTrend} />
          </div>
        </Card>
        <Card title="Up next" icon={ListOrdered} actions={<>{queue.data && <Badge tone={queue.data.paused ? 'warning' : 'good'}>{queue.data.paused ? 'Paused' : 'Running'}</Badge>}{open('/queue', 'Queue')}</>}>
          {pending.length ? (
            <ul className="divide-rows">
              {pending.slice(0, 4).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                  <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{i.file_name}</span>
                    <span className="block text-xs text-muted">{i.state} · {i.copies === null ? 'repeats forever' : `${i.completed} of ${i.copies} done`}</span></span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{duration(i.print_seconds)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty icon={ListOrdered} title="Queue is empty" action={<Link className="btn" to="/library">Add from library</Link>} />}
        </Card>
      </div>

      <button className="btn w-full" aria-expanded={more} onClick={() => { write('dashboard-more', more ? '' : '1'); setMore(!more); }}>
        <ChevronDown size={14} className={more ? 'rotate-180' : ''} aria-hidden />{more ? 'Show less' : 'More: quick actions, totals, filament, history'}
      </button>
      {more && (
        <>
          <QuickActions printButtons={false} />
          <Card title="Printer screen" actions={open('/screen', 'All options')}>
            <A1Screen />
          </Card>
          <DashboardTiles simulated={!!live.status?.simulated} />
          <div className="grid gap-4 md:grid-cols-2">
        <Card title="Fans and speed" icon={Fan}>
          <div className="space-y-3">
            {([['Part cooling', t.part_fan, 100, Fan], ['Hotend (automatic)', t.hotend_fan, 100, Fan], ['Speed', t.speed_percent, 166, Gauge]] as const).map(([label, amount, max, Icon]) => (
              <div key={label}>
                <div className="mb-1 flex items-center justify-between text-xs"><span className="flex items-center gap-1.5 text-muted"><Icon size={13} aria-hidden />{label}</span><b className="tabular-nums">{value(amount, '%')}</b></div>
                <Progress label={label} percent={((amount ?? 0) / max) * 100} />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Filament" icon={Layers} actions={open('/ams', 'AMS lite')}>
          {t.trays.length ? (
            <div className="flex flex-wrap justify-between gap-2">
              {t.trays.map((tray) => (
                <div key={tray.id} className={`min-w-14 flex-1 rounded-lg border p-2 text-center ${t.active_tray === tray.id ? 'border-accent bg-accent/10' : 'border-transparent'}`}>
                  <div className="flex justify-center"><Spool color={tray.color} size={44} /></div>
                  <div className="mt-1 text-xs font-medium">{tray.material ?? 'Empty'}</div>
                  <div className="text-[10px] text-muted">{t.active_tray === tray.id ? 'In use' : tray.id === 254 ? 'External' : `Slot ${(tray.id % 4) + 1}`}</div>
                </div>
              ))}
            </div>
          ) : <Empty>The printer has not reported any spools.</Empty>}
        </Card>
        <Card title="Recent prints" icon={Printer} actions={open('/history', 'History')}>
          {history.data?.length ? (
            <ul className="divide-rows">
              {history.data.slice(0, 5).map((r) => {
                const [Icon, color] = r.state === 'success' ? [Check, 'text-good'] : r.state === 'failed' ? [X, 'text-critical'] : [CircleStop, 'text-muted'];
                return (
                  <li key={r.id} className="flex items-center gap-2.5 py-2 first:pt-0">
                    <Icon size={15} className={`shrink-0 ${color}`} aria-label={r.state} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{jobName(r.name)}</span><span className="block text-xs text-muted">{r.state} · {when(r.started_at)}</span></span>
                    {!!r.simulated && <Badge tone="warning">Sim</Badge>}
                  </li>
                );
              })}
            </ul>
          ) : <Empty icon={Printer} title="Nothing printed yet">Finished prints are listed here.</Empty>}
        </Card>
        <Card title="Connection and activity" icon={Cable} className="md:col-span-2" actions={open('/connectivity', 'Manage')}>
          <dl className="grid grid-cols-2 gap-3 border-b border-line pb-3">
            <Fact label="Link">{status.configured ? status.via.name : 'None'}</Fact>
            <Fact label="Gateway">{status.via.type === 'gateway' ? (status.via.online ? 'Online' : 'Offline') : 'Not in use'}</Fact>
            <Fact label="Firmware">{value(status.telemetry.firmware)}</Fact>
            <Fact label="Nozzle">{value(t.nozzle_diameter, ' mm')}</Fact>
          </dl>
          <ul className="mt-2 space-y-1.5">
            {events.data?.slice(0, 4).map((e) => (
              <li key={e.id} className="flex justify-between gap-3 text-xs"><span className={`min-w-0 truncate ${e.level === 'error' ? 'text-critical' : ''}`} title={e.message}>{e.message}</span><span className="shrink-0 text-muted">{new Date(e.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></li>
            ))}
            {events.data && !events.data.length && <li className="text-xs text-muted">No activity yet.</li>}
          </ul>
        </Card>
          </div>
        </>
      )}
    </Page>
  );
}
