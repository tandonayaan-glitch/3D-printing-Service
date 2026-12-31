import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Printer3D } from '../components/Printer3D';
import { QuickActions } from '../components/QuickActions';
import { Card, CameraView, Disconnected, Page, Progress } from '../components/ui';
import { duration, jobName, value } from '../lib/format';
import { layerProgress, type PreviewState, type Toolpath } from '../lib/playback';
import { useStore } from '../lib/store';
import type { LibraryFile, PrintRecord } from '../lib/types';
import { useData } from '../lib/useData';

/** The camera beside a 3D view. For prints started here, the 3D part is the real
 *  sliced file, drawn up to the layer the printer reports. */
export default function Live() {
  const { live } = useStore();
  const t = live.status?.telemetry;
  const printing = !!t?.busy;
  const history = useData<PrintRecord[]>('/history?limit=5', 5000);
  const record = printing ? history.data?.find((r) => r.state === 'printing' && r.file_id) : undefined;
  return (
    <Page title="Live view" description="Watch the print: camera, model and readings together.">
      <Disconnected />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="3D view" description={record ? 'Your sliced file, drawn to the reported layer. Not a scan of the real part.' : 'Drag to turn.'}>
          {record ? <JobModel key={record.id} fileId={record.file_id!} plate={record.plate ?? 1} />
            : <Printer3D t={t} online={!!live.status?.connected} className="mx-auto w-full max-w-xl" />}
        </Card>
        <Card title="Camera"><CameraView /></Card>
      </div>
      <Card title={printing ? jobName(t!.job_name) : 'Nothing is printing'} actions={<Link className="btn" to="/control">All controls</Link>}>
        {printing && <Progress percent={t!.progress ?? 0} />}
        <dl className="mt-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3 lg:grid-cols-6">
          {([['Progress', value(t?.progress, '%')], ['Layer', `${value(t?.layer)} / ${t?.total_layers ?? '—'}`],
            ['Time left', printing && t?.remaining_min != null ? duration(t.remaining_min * 60) : '—'],
            ['Nozzle', value(t?.nozzle_temp, ' °C')], ['Bed', value(t?.bed_temp, ' °C')], ['Speed', t?.speed_name ?? '—']] as const).map(([label, amount]) => (
            <div key={label}><dt className="label">{label}</dt><dd className="font-semibold tabular-nums">{amount}</dd></div>
          ))}
        </dl>
      </Card>
      <QuickActions />
    </Page>
  );
}

function JobModel({ fileId, plate }: { fileId: number; plate: number }) {
  const { live } = useStore();
  const t = live.status?.telemetry;
  const path = useData<Toolpath>(`/files/${fileId}/plates/${plate}/toolpath`);
  const files = useData<{ files: LibraryFile[] }>('/files');
  const filaments = files.data?.files.find((f) => f.id === fileId)?.meta.plates.find((p) => p.index === plate)?.filaments;
  const colours = JSON.stringify(Object.fromEntries((filaments ?? []).map((f) => [f.id, f.color ?? '#10b981'])));
  const progress = useMemo(() => (path.data ? layerProgress(path.data.tools, t?.layer ?? 0, t?.total_layers ?? 0) : 0), [path.data, t?.layer, t?.total_layers]);
  const preview = useMemo<PreviewState | null>(
    () => (path.data ? { id: `live:${fileId}:${plate}`, path: path.data, progress, colours: JSON.parse(colours) as Record<number, string> } : null),
    [path.data, fileId, plate, progress, colours]);
  return <Printer3D t={t} online={!!live.status?.connected} preview={preview} className="mx-auto w-full max-w-xl" />;
}
