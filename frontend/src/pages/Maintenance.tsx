import { Check, Plus, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, Empty, Page, Progress, Skeleton, Stat } from '../components/ui';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';

interface Item { id: number; task: string; interval_hours: number | null; interval_days: number | null; interval_prints: number | null; prints_since: number; notes: string; hours_since: number; days_since: number | null; due: boolean }
interface Data { print_hours: number; items: Item[] }

/** How far through its interval a task is, whichever limit is closest. */
const wear = (m: Item) => Math.max(m.interval_hours ? m.hours_since / m.interval_hours : 0, m.interval_days && m.days_since !== null ? m.days_since / m.interval_days : 0, m.interval_prints ? m.prints_since / m.interval_prints : 0) * 100;

export default function Maintenance() {
  const { act, confirm } = useStore();
  const { data, reload } = useData<Data>('/maintenance');
  const [task, setTask] = useState({ task: '', prints: '', hours: '', days: '' });
  const items = [...(data?.items ?? [])].sort((a, b) => wear(b) - wear(a));
  const due = items.filter((i) => i.due).length;
  return (
    <Page title="Maintenance" description="Reminders by number of prints, printing hours or days. Suggestions you can change; only the lead screw interval is Bambu's.">
      {!data ? <Skeleton className="h-24" /> : (
        <div className="grid grid-cols-3 gap-3">
          <Card><Stat label="Printing hours" value={data.print_hours} sub="real prints only" /></Card>
          <Card><Stat label="Due now" value={<span className={due ? 'text-warning' : ''}>{due}</span>} /></Card>
          <Card><Stat label="Tasks" value={items.length} /></Card>
        </div>
      )}
      <Card title="Tasks" className="!pb-1">
        {items.length ? (
          <ul className="divide-rows">
            {items.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-[13px]">
                <span className="min-w-48 flex-1"><span className="flex items-center gap-2 font-medium">{m.task}{m.due && <Badge tone="warning">Due</Badge>}</span>
                  <span className="block text-xs tabular-nums text-muted">{[m.interval_prints && `${m.prints_since}/${m.interval_prints} prints`, m.interval_hours && `${m.hours_since}/${m.interval_hours} h`, m.interval_days && `${m.days_since ?? '–'}/${m.interval_days} d`].filter(Boolean).join(' · ')}</span>
                  {m.notes && <span className="block text-xs text-muted">{m.notes}</span>}</span>
                <span className="w-full sm:w-48"><Progress label={`${m.task} interval used`} percent={wear(m)} /></span>
                <button className="btn" onClick={async () => { await act(`/maintenance/${m.id}/done`, {}, { success: 'Marked done' }); void reload(); }}><Check size={14} aria-hidden />Done</button>
                <button className="btn-ghost btn-icon" aria-label={`Delete ${m.task}`} onClick={async () => { if (await confirm(`Delete the task “${m.task}”?`)) { await act(`/maintenance/${m.id}`, {}, { method: 'DELETE' }); void reload(); } }}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        ) : <Empty icon={Wrench} title="No tasks">Add one below.</Empty>}
      </Card>
      <Card title="Add a task">
        <form className="flex flex-wrap items-end gap-2 text-xs text-muted" onSubmit={async (e) => { e.preventDefault(); if (await act('/maintenance', { task: task.task, interval_prints: Number(task.prints) || null, interval_hours: Number(task.hours) || null, interval_days: Number(task.days) || null })) { setTask({ task: '', prints: '', hours: '', days: '' }); void reload(); } }}>
          <label className="min-w-48 flex-1">Task<input className="field block w-full text-ink" required value={task.task} onChange={(e) => setTask({ ...task, task: e.target.value })} /></label>
          <label>Every (prints)<input className="field block w-24 text-ink" inputMode="numeric" value={task.prints} onChange={(e) => setTask({ ...task, prints: e.target.value })} /></label>
          <label>Every (hours)<input className="field block w-24 text-ink" inputMode="decimal" value={task.hours} onChange={(e) => setTask({ ...task, hours: e.target.value })} /></label>
          <label>Every (days)<input className="field block w-24 text-ink" inputMode="decimal" value={task.days} onChange={(e) => setTask({ ...task, days: e.target.value })} /></label>
          <button className="btn-primary"><Plus size={14} aria-hidden />Add</button>
        </form>
      </Card>
    </Page>
  );
}
