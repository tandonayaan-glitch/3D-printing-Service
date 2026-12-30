import { useState } from 'react';
import { LineChart } from '../components/charts';
import { CameraView, Card, Empty, Page, Progress, Stat } from '../components/ui';
import { duration, value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { AppEvent, LibraryFile } from '../lib/types';

interface Sample { ts: number; nozzle: number; nozzle_target: number; bed: number; bed_target: number; fan: number | null }

function SkipObjects() {
  const { live, act } = useStore();
  const files = useData<{ files: LibraryFile[] }>('/files');
  const history = useData<{ file_id: number; plate: number; state: string }[]>('/history?limit=1', 10000);
  const [chosen, setChosen] = useState<number[]>([]);
  const t = live.status?.telemetry;
  const current = history.data?.[0];
  const active = current && ['starting', 'printing'].includes(current.state);
  const objects = active ? files.data?.files.find((f) => f.id === current.file_id)?.meta.plates.find((p) => p.index === current.plate)?.objects ?? [] : [];
  if (!t?.busy || objects.length < 2) return <Empty>Available while a multi-object print started from A1 Studio is running.</Empty>;
  return (
    <div className="text-sm">
      {objects.map((o) => {
        const skipped = t.skipped_objects.includes(o.id);
        return (
          <label key={o.id} className="flex items-center gap-2">
            <input type="checkbox" disabled={skipped} checked={skipped || chosen.includes(o.id)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, o.id] : chosen.filter((i) => i !== o.id))} />
            {o.name} <span className="text-muted">#{o.id}{skipped && ' · skipped'}</span>
          </label>
        );
      })}
      <button className="btn-danger mt-2" disabled={!chosen.length} onClick={async () => { if (await act('/control/skip-objects', { ids: chosen }, { success: 'Skip sent', idempotent: true })) setChosen([]); }}>Skip selected</button>
    </div>
  );
}

export default function Monitoring() {
  const { live } = useStore();
  const [minutes, setMinutes] = useState(30);
  const temps = useData<Sample[]>(`/temperatures?minutes=${minutes}`, 5000);
  const events = useData<AppEvent[]>('/events');
  const status = live.status;
  const t = status?.telemetry;
  const rows = temps.data ?? [];
  const times = rows.map((r) => r.ts);
  const temperature = (key: 'nozzle' | 'bed', color: string) => (
    <LineChart unit="°" times={times} series={[
      { label: `${key} actual`, color, values: rows.map((r) => r[key]) },
      { label: `${key} target`, color, dashed: true, values: rows.map((r) => r[`${key}_target`]) },
    ]} />
  );
  return (
    <Page title="Monitoring">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Camera"><CameraView /></Card>
        <Card title={t?.job_name && t.busy ? t.job_name : 'Print status'}>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="State" value={status?.connected ? t?.gcode_state ?? '—' : 'Offline'} sub={t?.stage ?? undefined} />
            <Stat label="Layer" value={value(t?.layer)} sub={`of ${t?.total_layers ?? '—'}`} />
            <Stat label="Remaining" value={t?.busy && t.remaining_min !== null ? duration(t.remaining_min * 60) : '—'} />
            <Stat label="Speed" value={value(t?.speed_percent, '%')} />
            <Stat label="Wi-Fi" value={value(t?.wifi_signal)} />
            <Stat label="Connection" value={status?.connected ? 'Up' : 'Down'} sub={status?.connected_since ? `since ${when(status.connected_since)}` : undefined} />
          </div>
          <div className="mt-3"><Progress percent={t?.busy ? t.progress ?? 0 : 0} /></div>
          {t?.errors.map((e) => <p key={e.code} className="mt-2 text-sm text-red-500">Error {e.code}</p>)}
        </Card>
      </div>
      <Card title="Temperatures and fan" actions={[15, 30, 120, 720].map((m) => <button key={m} className={m === minutes ? 'btn-primary' : 'btn'} onClick={() => setMinutes(m)}>{m < 60 ? `${m} min` : `${m / 60} h`}</button>)}>
        <div className="grid gap-4 lg:grid-cols-3">
          {temperature('nozzle', 'var(--series-2)')}
          {temperature('bed', 'var(--series-1)')}
          <LineChart unit="%" max={100} times={times} series={[{ label: 'part fan', color: 'var(--series-3)', values: rows.map((r) => r.fan) }]} />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Skip objects"><SkipObjects /></Card>
        <Card title="Notifications">
          <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
            {events.data?.map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span className={e.level === 'error' ? 'text-red-500' : ''}>{e.message}</span>
                <span className="shrink-0 text-xs text-muted">{when(e.ts)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
