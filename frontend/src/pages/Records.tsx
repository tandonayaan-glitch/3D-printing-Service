import { useState } from 'react';
import { Card, Empty, Page, Stat } from '../components/ui';
import { duration, value, when } from '../lib/format';
import { useData } from '../lib/useData';
import type { PrintRecord } from '../lib/types';

export function History() {
  const { data } = useData<PrintRecord[]>('/history', 10000);
  const [search, setSearch] = useState('');
  const rows = data?.filter((r) => `${r.name} ${r.state}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <Page title="Print History">
      <input className="field w-full max-w-sm" placeholder="Search name or result" value={search} onChange={(e) => setSearch(e.target.value)} />
      <Card>
        {rows?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="label"><tr><th className="py-1">Job</th><th>Result</th><th>Started</th><th>Duration</th><th>Filament</th><th>Source</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="py-1.5 pr-3">{r.name}{r.plate && ` · plate ${r.plate}`}{r.error && <div className="text-xs text-muted">{r.error}</div>}</td>
                    <td className={r.state === 'success' ? 'text-green-600 dark:text-green-400' : r.state === 'failed' ? 'text-red-500' : ''}>{r.state}</td>
                    <td>{when(r.started_at)}</td><td>{duration(r.duration_s)}</td><td>{value(r.filament_g, ' g')}</td>
                    <td>{r.simulated ? 'simulated' : r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No prints recorded yet.</Empty>}
      </Card>
    </Page>
  );
}

interface Period { period: string; success: number; failed: number; hours: number }
interface Stats {
  totals: { total: number; success: number; failed: number; cancelled: number; unknown: number; hours: number; grams: number; success_rate: number | null };
  weekly: Period[]; monthly: Period[]; top: { name: string; count: number }[];
}

function Bars({ rows }: { rows: { label: string; amount: number; note: string }[] }) {
  const max = Math.max(1e-9, ...rows.map((r) => r.amount));
  if (!rows.length) return <Empty>No data yet.</Empty>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-2" title={r.note}>
          <span className="w-28 shrink-0 truncate">{r.label}</span>
          <span className="h-3 flex-1"><span className="block h-full rounded-r" style={{ width: `${(100 * r.amount) / max}%`, background: 'var(--series-1)' }} /></span>
          <span className="w-32 shrink-0 text-right text-xs text-muted">{r.note}</span>
        </li>
      ))}
    </ul>
  );
}

export function Analytics() {
  const [simulated, setSimulated] = useState(false);
  const { data } = useData<Stats>(`/analytics?simulated=${simulated}`, 30000);
  const s = data?.totals;
  const periods = (rows: Period[] = []) => rows.map((p) => ({ label: p.period, amount: p.hours, note: `${p.hours.toFixed(1)} h · ✓${p.success} ✕${p.failed}` }));
  return (
    <Page title="Analytics">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={simulated} onChange={(e) => setSimulated(e.target.checked)} />Show simulated prints instead of real ones</label>
      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Prints" value={s?.total ?? '—'} />
          <Stat label="Successful" value={s?.success ?? '—'} />
          <Stat label="Failed" value={s?.failed ?? '—'} sub={s ? `${s.cancelled} cancelled, ${s.unknown} unknown` : undefined} />
          <Stat label="Success rate" value={value(s?.success_rate, '%')} sub="successful ÷ (successful + failed)" />
          <Stat label="Printing hours" value={s ? s.hours.toFixed(1) : '—'} />
          <Stat label="Filament used" value={s ? `${s.grams.toFixed(0)} g` : '—'} sub="successful prints with an estimate" />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Printing hours by week"><Bars rows={periods(data?.weekly)} /></Card>
        <Card title="Printing hours by month"><Bars rows={periods(data?.monthly)} /></Card>
        <Card title="Most printed"><Bars rows={(data?.top ?? []).map((t) => ({ label: t.name, amount: t.count, note: `${t.count}×` }))} /></Card>
      </div>
    </Page>
  );
}
