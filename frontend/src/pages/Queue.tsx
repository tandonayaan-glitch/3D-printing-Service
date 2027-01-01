import { ArrowDown, ArrowUp, Box, GripVertical, ListOrdered, Pause, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Empty, Page, PlateBanner, Progress, Skeleton, Stat, type Tone } from '../components/ui';
import { duration, jobName } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Queue as Data, QueueItem } from '../lib/types';

const TONE: Record<string, Tone> = { active: 'good', pending: 'neutral', held: 'warning', done: 'accent' };
const STEPS = [
  ['Add', 'Choose copies or repeat forever, from Upload or Library.'], ['Resume', 'The queue starts paused. Resume it to run.'],
  ['Clear the plate', 'Remove the part and confirm, or tick the box on a file whose own G-code removes it.'], ['If something fails', 'A failed, stopped or unclear print pauses the queue.'],
];

export default function Queue() {
  const { live, act, confirm } = useStore();
  const { data, reload } = useData<Data>(`/queue`, 3000);
  const [dragged, setDragged] = useState<number | null>(null);
  const run = async (path: string, body: Record<string, unknown> = {}, method = 'POST') => {
    await act(path, body, { method });
    void reload();
  };
  const reorder = (from: number, to: number) => {
    const ids = data!.items.map((i) => i.id);
    if (from === to || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void run('/queue/reorder', { ids });
  };
  const name = (id: number | null) => data?.items.find((i) => i.id === id)?.file_name ?? '—';
  const setCopies = (item: QueueItem, text: string) => {
    const copies = text.trim() === '' || text === '∞' ? null : Number(text);
    if (copies !== item.copies) void run(`/queue/${item.id}`, { copies }, 'PATCH');
  };
  const title = data?.paused ? 'Queue paused' : data?.active ? 'Queue printing' : live.plate_clear ? 'Queue running' : 'Queue waiting for plate clearance';

  return (
    <Page title="Print Queue" description="Higher priority prints first. Each copy waits for you to clear the plate, unless you tick that its file does it."
      actions={data && (data.paused
        ? <button className="btn-primary" onClick={() => run('/queue/resume')}><Play size={14} aria-hidden />Resume queue</button>
        : <button className="btn" onClick={() => run('/queue/pause')}><Pause size={14} aria-hidden />Pause queue</button>)}>
      <PlateBanner />
      {!data ? <Skeleton className="h-28" /> : (
        <Card title={<>{title}<Badge tone={data.paused ? 'warning' : 'good'}>{data.paused ? 'Paused' : 'Running'}</Badge></>} description={data.paused ? data.reason ?? undefined : undefined}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Current job" value={<span className="block truncate text-sm" title={name(data.active)}>{name(data.active)}</span>} />
            <Stat label="Next job" value={<span className="block truncate text-sm" title={name(data.next)}>{name(data.next)}</span>} />
            <Stat label="Remaining time" value={`${duration(data.remaining_seconds)}${data.has_unlimited ? ' + ∞' : ''}`} sub={data.estimate_incomplete ? 'some files have no estimate' : undefined} />
            <Stat label="Remaining filament" value={`${data.remaining_grams} g${data.has_unlimited ? ' + ∞' : ''}`} />
          </div>
          <label className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={!!data.clear_failed} onChange={(e) => run('/queue/clear-failed', { enabled: e.target.checked }, 'PUT')} />
            <span>If a print fails, push it off and carry on
              <span className="block text-xs text-muted">Only for jobs ticked Start without me. It waits for a 30 °C bed, and stops after two failures in a row.</span></span>
          </label>
        </Card>
      )}
      {data && !data.items.length && (
        <Card><Empty icon={ListOrdered} title="The queue is empty" action={<><Link className="btn-primary" to="/library">Open library</Link><Link className="btn" to="/upload">Upload</Link></>}>Add plates to print them one after another.</Empty></Card>
      )}
      {!!data?.items.length && (
        <Card className="overflow-hidden !p-0">
          <ol className="divide-rows">
            {data.items.map((item, index) => (
              <li key={item.id} draggable onDragStart={() => setDragged(index)} onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (dragged !== null) reorder(dragged, index); setDragged(null); }} onDragEnd={() => setDragged(null)}
                className={`flex flex-wrap items-center gap-3 px-4 py-4 text-[13px] sm:px-5 ${dragged === index ? 'opacity-40' : ''}`}>
                <GripVertical size={15} className="hidden shrink-0 cursor-grab text-muted sm:block" aria-hidden />
                <span className="w-4 shrink-0 text-center text-xs tabular-nums text-muted">{index + 1}</span>
                <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-panel-2">
                  {item.has_thumbnail
                    ? <img src={`/api/files/${item.file_id}/plates/${item.plate}/thumbnail`} alt="" className="h-full w-full object-contain" />
                    : <Box size={22} strokeWidth={1.25} className="text-muted" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium" title={item.file_name}>{jobName(item.file_name)}</span>
                    {item.plate > 1 && <span className="shrink-0 text-xs text-muted">plate {item.plate}</span>}
                    <Badge tone={TONE[item.state]}>{item.state}</Badge>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                    <span>{item.completed} done{item.failed > 0 && `, ${item.failed} failed`}</span><span aria-hidden>·</span>
                    <span>{item.remaining === null ? 'repeats forever' : `${item.remaining} left`}</span><span aria-hidden>·</span>
                    <span>{duration(item.print_seconds)} each</span>
                  </div>
                  {!!item.simulated !== !!live.status?.simulated && (
                    <div className="mt-0.5 text-xs text-warning">{item.simulated ? 'Queued in the simulator, so it will not print here' : 'Real job, so the simulator skips it'}</div>
                  )}
                  <label className="mt-1.5 flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={!!item.options?.auto_next} onChange={(e) => run(`/queue/${item.id}`, { auto_next: e.target.checked }, 'PATCH')} />
                    <span>Start without me, first copy included <span className="text-muted">(this file clears the bed itself)</span></span>
                  </label>
                  {item.copies !== null && <div className="mt-2 max-w-sm"><Progress label="Copies done" percent={(100 * item.completed) / item.copies} /></div>}
                </div>
                {/* Fixed widths keep every row's controls in the same columns. */}
                <div className="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 sm:ml-auto sm:w-auto sm:flex-nowrap">
                  <label className="flex items-center gap-2 text-xs text-muted">Copies <input key={`${item.copies}`} className="field w-16 text-center text-ink" defaultValue={item.copies ?? '∞'}
                    onBlur={(e) => setCopies(item, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
                  <label className="flex items-center gap-2 text-xs text-muted">Priority <input key={`p${item.priority}`} className="field w-14 text-center text-ink" inputMode="numeric" defaultValue={item.priority}
                    onBlur={(e) => Number(e.target.value) !== item.priority && run(`/queue/${item.id}`, { priority: Math.trunc(Number(e.target.value)) || 0 }, 'PATCH')}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
                  <span className="flex items-center gap-1">
                    <button className="btn-ghost btn-icon" aria-label="Move up" disabled={index === 0} onClick={() => reorder(index, index - 1)}><ArrowUp size={14} /></button>
                    <button className="btn-ghost btn-icon" aria-label="Move down" disabled={index === data.items.length - 1} onClick={() => reorder(index, index + 1)}><ArrowDown size={14} /></button>
                    <span className="flex w-20 justify-center">
                      {(item.state === 'pending' || item.state === 'held') && (
                        <button className="btn w-full" onClick={() => run(`/queue/${item.id}`, { held: item.state !== 'held' }, 'PATCH')}>{item.state === 'held' ? 'Release' : 'Hold'}</button>
                      )}
                    </span>
                    <button className="btn-ghost btn-icon hover:!text-critical" aria-label="Remove" disabled={item.state === 'active'} onClick={async () => { if (await confirm('Remove this job from the queue?')) void run(`/queue/${item.id}`, {}, 'DELETE'); }}><Trash2 size={14} /></button>
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <details className="card text-[13px]" open={!!data && !data.items.length}>
        <summary className="cursor-pointer font-medium">How the queue works</summary>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {STEPS.map(([heading, text], i) => (
            <li key={heading} className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line text-xs font-semibold">{i + 1}</span><span><b className="block">{heading}</b><span className="text-muted">{text}</span></span></li>
          ))}
        </ol>
      </details>
    </Page>
  );
}
