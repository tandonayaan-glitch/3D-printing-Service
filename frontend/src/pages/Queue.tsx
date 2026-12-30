import { Card, Empty, Page, PlateBanner, Progress, Stat } from '../components/ui';
import { duration } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { Queue as Data, QueueItem } from '../lib/types';

export default function Queue() {
  const { live, act, confirm } = useStore();
  const { data, reload } = useData<Data>(`/queue`, 3000);
  const run = async (path: string, body: Record<string, unknown> = {}, method = 'POST') => {
    await act(path, body, { method });
    reload();
  };
  const move = (index: number, by: number) => {
    const ids = data!.items.map((i) => i.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    run('/queue/reorder', { ids });
  };
  const name = (id: number | null) => data?.items.find((i) => i.id === id)?.file_name ?? '—';
  const setCopies = (item: QueueItem, text: string) => {
    const copies = text.trim() === '' || text === '∞' ? null : Number(text);
    if (copies !== item.copies) run(`/queue/${item.id}`, { copies }, 'PATCH');
  };

  return (
    <Page title="Print Queue">
      <PlateBanner />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[['Add', 'Put a plate in the queue from Upload or Library. Choose a number of copies, or repeat forever.'],
          ['Resume', 'The queue starts paused. Press Resume queue when you want it to run.'],
          ['Clear the plate', 'After each print, remove the part and confirm. That confirmation starts the next copy.'],
          ['If something fails', 'A failed, stopped or unclear print pauses the queue until you resume it.']].map(([title, text], i) => (
          <div key={title} className="tile flex gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent/15 font-bold text-accent">{i + 1}</span>
            <div><div className="text-sm font-semibold">{title}</div><p className="text-xs text-muted">{text}</p></div>
          </div>
        ))}
      </div>
      <Card actions={data?.paused
        ? <button className="btn-primary" onClick={() => run('/queue/resume')}>Resume queue</button>
        : <button className="btn" onClick={() => run('/queue/pause')}>Pause queue</button>}
        title={data?.paused ? 'Queue paused' : data?.active ? 'Queue printing' : live.plate_clear ? 'Queue running' : 'Queue waiting for plate clearance'}>
        {data?.paused && data.reason && <p className="mb-3 text-sm text-amber-600 dark:text-amber-400">{data.reason}</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Current job" value={<span className="text-sm">{name(data?.active ?? null)}</span>} />
          <Stat label="Next job" value={<span className="text-sm">{name(data?.next ?? null)}</span>} />
          <Stat label="Remaining time" value={`${duration(data?.remaining_seconds ?? 0)}${data?.has_unlimited ? ' + ∞' : ''}`} sub={data?.estimate_incomplete ? 'some files have no estimate' : undefined} />
          <Stat label="Remaining filament" value={`${data?.remaining_grams ?? 0} g${data?.has_unlimited ? ' + ∞' : ''}`} />
        </div>
      </Card>
      {!data?.items.length && <Empty>The queue is empty. Add plates from Upload or the Library.</Empty>}
      {data?.items.map((item, index) => (
        <div key={item.id} className="card flex flex-wrap items-center gap-3 text-sm">
          <div className="grid h-14 w-14 place-items-center overflow-hidden rounded border border-line bg-field">
            {item.has_thumbnail && <img src={`/api/files/${item.file_id}/plates/${item.plate}/thumbnail`} alt="" className="h-full w-full object-contain" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{item.file_name} · plate {item.plate}</div>
            <div className="text-muted">
              {item.state} · {item.completed} done{item.failed > 0 && `, ${item.failed} failed`} · {item.remaining === null ? 'repeats forever' : `${item.remaining} remaining`} · {duration(item.print_seconds)} each
            </div>
            {item.copies !== null && <div className="mt-2 max-w-md"><Progress percent={(100 * item.completed) / item.copies} /></div>}
          </div>
          <label>Copies <input key={`${item.copies}`} className="field w-16 text-right" defaultValue={item.copies ?? '∞'}
            onBlur={(e) => setCopies(item, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
          <label>Priority <input key={`p${item.priority}`} className="field w-14 text-right" inputMode="numeric" defaultValue={item.priority}
            onBlur={(e) => Number(e.target.value) !== item.priority && run(`/queue/${item.id}`, { priority: Math.trunc(Number(e.target.value)) || 0 }, 'PATCH')}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
          <button className="btn" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
          <button className="btn" aria-label="Move down" disabled={index === data.items.length - 1} onClick={() => move(index, 1)}>↓</button>
          {(item.state === 'pending' || item.state === 'held') && (
            <button className="btn" onClick={() => run(`/queue/${item.id}`, { held: item.state !== 'held' }, 'PATCH')}>{item.state === 'held' ? 'Release' : 'Hold'}</button>
          )}
          <button className="btn-danger" disabled={item.state === 'active'} onClick={async () => { if (await confirm('Remove this job from the queue?')) run(`/queue/${item.id}`, {}, 'DELETE'); }}>Remove</button>
        </div>
      ))}
      <p className="text-xs text-muted">Higher priority prints first. The A1 cannot remove parts itself: every copy waits for your plate confirmation.</p>
    </Page>
  );
}
