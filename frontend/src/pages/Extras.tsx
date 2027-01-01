import { CalendarDays, ChevronLeft, ChevronRight, Coins, Eraser } from 'lucide-react';
import { useState } from 'react';
import { Card, Page, Skeleton } from '../components/ui';
import { when } from '../lib/format';
import { stored, write } from '../lib/theme';
import type { LibraryFile, PrintRecord } from '../lib/types';
import { useData } from '../lib/useData';

const Empty = ({ children }: { children: string }) => <p className="text-[13px] text-muted">{children}</p>;

export function Costs() {
  const files = useData<{ files: LibraryFile[] }>('/files').data?.files;
  const prints = useData<PrintRecord[]>('/history?limit=1000', 30000).data;
  const [price, setPrice] = useState(() => stored('price-per-kg') ?? '');
  const perGram = Number(price) > 0 ? Number(price) / 1000 : 0;
  const cost = (g: number | null | undefined) => (perGram && g != null ? (g * perGram).toFixed(2) : '—');
  // Failed and cancelled prints may have used only part of their filament, so they are left out.
  const done = (prints ?? []).filter((p) => p.state === 'success' && !p.simulated && p.filament_g != null);
  const grams = done.reduce((sum, p) => sum + p.filament_g!, 0);
  return (
    <Page title="Print costs" description="What the filament in each file and print costs.">
      <Card title="Your filament price" icon={Coins}>
        <label className="flex flex-wrap items-center gap-2 text-[13px]">Price of 1 kg
          <input className="field w-28 text-right" inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); write('price-per-kg', e.target.value); }} />
          <span className="text-muted">in your own currency. Saved in this browser.</span>
        </label>
        <p className="mt-3 text-[13px]">Successful real prints: <b>{Math.round(grams)} g</b>, costing <b>{cost(grams)}</b>.</p>
      </Card>
      <Card title="Files in the library" icon={Coins}>
        {!files ? <Skeleton /> : !files.length ? <Empty>No files yet.</Empty> : (
          <ul className="divide-rows text-[13px]">
            {files.flatMap((f) => f.meta.plates.map((p) => (
              <li key={`${f.id}-${p.index}`} className="flex justify-between gap-4 py-1.5">
                <span className="min-w-0 break-words">{f.name}{f.meta.plates.length > 1 && ` (plate ${p.index})`}</span>
                <span className="whitespace-nowrap tabular-nums">{p.weight_g == null ? '—' : `${p.weight_g} g`} · <b>{cost(p.weight_g)}</b></span>
              </li>
            )))}
          </ul>
        )}
      </Card>
    </Page>
  );
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function Calendar() {
  const prints = useData<PrintRecord[]>('/history?limit=1000', 15000).data;
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [picked, setPicked] = useState<string | null>(null);
  const days = new Map<string, PrintRecord[]>();
  for (const p of prints ?? []) {
    const key = dayKey(new Date(p.started_at * 1000));
    days.set(key, [...(days.get(key) ?? []), p]);
  }
  const y = month.getFullYear(), m = month.getMonth();
  const blanks = (month.getDay() + 6) % 7; // weeks start on Monday
  const length = new Date(y, m + 1, 0).getDate();
  const move = (by: number) => { setMonth(new Date(y, m + by, 1)); setPicked(null); };
  const list = picked ? days.get(picked) ?? [] : [];
  return (
    <Page title="Print calendar" description="What printed each day. Green worked, red did not.">
      <Card title={month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} icon={CalendarDays}
        actions={<><button className="btn btn-icon" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={14} /></button><button className="btn btn-icon" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={14} /></button></>}>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}
          {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length }, (_, i) => {
            const key = dayKey(new Date(y, m, i + 1));
            const here = days.get(key) ?? [];
            const good = here.filter((p) => p.state === 'success').length;
            const bad = here.filter((p) => p.state === 'failed').length;
            return (
              <button key={key} aria-pressed={picked === key} aria-label={`${i + 1}: ${here.length} prints`} onClick={() => setPicked(key)}
                className={`min-h-14 cursor-pointer rounded-lg border p-1 text-ink ${picked === key ? 'border-accent' : 'border-line'}`}>
                <span className="block text-xs">{i + 1}</span>
                {good > 0 && <span className="mr-1 font-semibold text-good">✓{good}</span>}
                {bad > 0 && <span className="font-semibold text-critical">✕{bad}</span>}
                {here.length > good + bad && <span className="ml-1">+{here.length - good - bad}</span>}
              </button>
            );
          })}
        </div>
      </Card>
      {picked && (
        <Card title="That day" icon={CalendarDays}>
          {!list.length ? <Empty>Nothing was printed.</Empty> : (
            <ul className="divide-rows text-[13px]">{list.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-x-4 py-1.5"><b className="font-medium">{p.name}</b><span className="text-muted">{p.state}{p.simulated ? ' (simulator)' : ''} · {when(p.started_at)}</span></li>)}</ul>
          )}
        </Card>
      )}
    </Page>
  );
}

interface Clear { ts: number; action: string; status: string }

export function ClearHistory() {
  const rows = useData<Clear[]>('/motion/eject/history', 10000).data;
  return (
    <Page title="Bed clear history" description="Every dry run and clear that was sent to the printer.">
      <Card title="Runs" icon={Eraser}>
        {!rows ? <Skeleton /> : !rows.length ? <Empty>No clears yet.</Empty> : (
          <ul className="divide-rows text-[13px]">{rows.map((r) => <li key={r.ts} className="flex flex-wrap justify-between gap-x-4 py-1.5"><b className="font-medium">{r.action}</b><span className="text-muted">{when(r.ts)} · {r.status}</span></li>)}</ul>
        )}
        <p className="mt-2 text-xs text-muted">The status says whether the printer took the commands, not whether the part came off. Refused attempts are not listed.</p>
      </Card>
    </Page>
  );
}
