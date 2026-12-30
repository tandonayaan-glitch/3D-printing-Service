import { ArrowDown, ArrowUp, GripVertical, Infinity as Forever, ListOrdered, Pause, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Empty, Page, PlateBanner, Progress, Skeleton, Stat, type Tone } from '../components/ui';
import { duration } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Queue as Data, QueueItem } from '../lib/types';

const TONE: Record<string, Tone> = { active: 'good', pending: 'neutral', held: 'warning', done: 'accent' };
const STEPS = [
  ['Add', 'Choose copies or repeat forever, from Upload or Library.'], ['Resume', 'The queue starts paused. Resume it to run.'],
  ['Clear the plate', 'After each print remove the part and confirm. That starts the next copy.'], ['If something fails', 'A failed, stopped or unclear print pauses the queue.'],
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
    <Page title="Print Queue" description="Higher priority prints first. The A1 cannot remove parts itself, so every copy waits for you."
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
                className={`flex flex-wrap items-center gap-3 p-3 text-[13px] ${dragged === index ? 'opacity-40' : ''}`}>
                <GripVertical size={15} className="hidden cursor-grab text-muted sm:block" aria-hidden />
                <span className="w-5 text-center text-xs tabular-nums text-muted">{index + 1}</span>
                <span className="grid h-12 w-12 place-items-center overflow-hidden rounded-lg bg-panel-2">
                  {item.has_thumbnail && <img src={`/api/files/${item.file_id}/plates/${item.plate}/thumbnail`} alt="" className="h-full w-full object-contain" />}
                </span>
                <span className="min-w-40 flex-1">
                  <span className="flex items-center gap-2"><span className="truncate font-medium">{item.file_name} · plate {item.plate}</span><Badge tone={TONE[item.state]}>{item.state}</Badge>{!!item.simulated !== !!live.status?.simulated && <Badge tone="warning">{item.simulated ? 'Queued in simulator: will not print here' : 'Real job: not run in simulator'}</Badge>}</span>
                  <span className="flex items-center gap-1 text-xs text-muted">{item.completed} done{item.failed > 0 && `, ${item.failed} failed`} · {item.remaining === null ? <><Forever size={13} aria-hidden />repeats forever</> : `${item.remaining} remaining`} · {duration(item.print_seconds)} each</span>
                  {item.copies !== null && <span className="mt-1.5 block max-w-xs"><Progress label="Copies done" percent={(100 * item.completed) / item.copies} /></span>}
                </span>
                <label className="flex items-center gap-1 text-xs text-muted">Copies <input key={`${item.copies}`} className="field w-14 text-right text-ink" defaultValue={item.copies ?? '∞'}
                  onBlur={(e) => setCopies(item, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
                <label className="flex items-center gap-1 text-xs text-muted">Priority <input key={`p${item.priority}`} className="field w-12 text-right text-ink" inputMode="numeric" defaultValue={item.priority}
                  onBlur={(e) => Number(e.target.value) !== item.priority && run(`/queue/${item.id}`, { priority: Math.trunc(Number(e.target.value)) || 0 }, 'PATCH')}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
                <span className="ml-auto flex gap-1">
                  <button className="btn-ghost btn-icon" aria-label="Move up" disabled={index === 0} onClick={() => reorder(index, index - 1)}><ArrowUp size={14} /></button>
                  <button className="btn-ghost btn-icon" aria-label="Move down" disabled={index === data.items.length - 1} onClick={() => reorder(index, index + 1)}><ArrowDown size={14} /></button>
                  {(item.state === 'pending' || item.state === 'held') && (
                    <button className="btn" onClick={() => run(`/queue/${item.id}`, { held: item.state !== 'held' }, 'PATCH')}>{item.state === 'held' ? 'Release' : 'Hold'}</button>
                  )}
                  <button className="btn-ghost btn-icon hover:!text-critical" aria-label="Remove" disabled={item.state === 'active'} onClick={async () => { if (await confirm('Remove this job from the queue?')) void run(`/queue/${item.id}`, {}, 'DELETE'); }}><Trash2 size={14} /></button>
                </span>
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
