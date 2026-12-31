import { BarChart3, Check, CircleHelp, CircleStop, History as HistoryIcon, LoaderCircle, Search, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { BarChart } from '../components/charts';
import { Badge, Card, Empty, Page, Segmented, Skeleton, Stat, type Tone } from '../components/ui';
import { duration, jobName, value, when } from '../lib/format';
import { useStore } from '../lib/store';
import { useData } from '../lib/useData';
import type { PrintRecord } from '../lib/types';

const RESULT: Record<string, [Tone, LucideIcon]> = {
  success: ['good', Check], failed: ['critical', X], cancelled: ['neutral', CircleStop], unknown: ['warning', CircleHelp],
  printing: ['accent', LoaderCircle], starting: ['accent', LoaderCircle],
};
const Result = ({ state }: { state: string }) => {
  const [tone, Icon] = RESULT[state] ?? (['neutral', CircleHelp] as const);
  return <Badge tone={tone}><Icon size={11} aria-hidden />{state}</Badge>;
};

export function History() {
  const { data } = useData<PrintRecord[]>('/history', 10000);
  const [search, setSearch] = useState('');
  const [result, setResult] = useState('all');
  const [source, setSource] = useState<'all' | 'real' | 'sim'>('all');
  const rows = data?.filter((r) => `${r.name} ${r.state}`.toLowerCase().includes(search.toLowerCase())
    && (result === 'all' || r.state === result) && (source === 'all' || (source === 'sim') === !!r.simulated));
  return (
    <Page title="Print History" description="Every print this app has seen, real and simulated." actions={
      <Segmented label="Source" value={source} onChange={setSource} options={[['all', 'All'], ['real', 'Real'], ['sim', 'Simulated']]} />}>
      <div className="flex flex-wrap gap-2">
        <div className="relative w-full max-w-sm"><Search size={14} className="absolute left-2.5 top-2.5 text-muted" aria-hidden />
          <input className="field w-full !pl-8" placeholder="Search name or result" aria-label="Search history" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="field" aria-label="Result" value={result} onChange={(e) => setResult(e.target.value)}>
          <option value="all">Any result</option>{['success', 'failed', 'cancelled', 'unknown'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {!rows ? <Skeleton className="h-64" /> : !rows.length ? (
        <Card><Empty icon={HistoryIcon} title={data!.length ? 'No prints match' : 'No prints recorded yet'}>{data!.length ? 'Try another filter.' : 'Prints appear here once they start.'}</Empty></Card>
      ) : (
        <Card className="overflow-hidden !p-0">
          <table className="w-full text-left text-[13px]">
            <thead className="label hidden border-b border-line md:table-header-group"><tr><th className="px-4 py-2 font-medium">Job</th><th className="px-2 font-medium">Result</th><th className="px-2 font-medium">Started</th><th className="px-2 text-right font-medium">Duration</th><th className="px-2 text-right font-medium">Filament</th><th className="px-4 font-medium">Source</th></tr></thead>
            <tbody className="divide-rows">
              {rows.map((r) => (
                <tr key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:table-row md:p-0">
                  <td className="w-full md:w-auto md:px-4 md:py-2.5"><span className="font-medium">{jobName(r.name)}</span>{r.plate ? <span className="text-muted"> · plate {r.plate}</span> : ''}{r.error && <div className="text-xs text-muted">{r.error}</div>}</td>
                  <td className="md:px-2"><Result state={r.state} /></td>
                  <td className="text-muted md:px-2">{when(r.started_at)}</td>
                  <td className="tabular-nums md:px-2 md:text-right">{duration(r.duration_s)}</td>
                  <td className="tabular-nums md:px-2 md:text-right">{value(r.filament_g, ' g')}</td>
                  <td className="md:px-4">{r.simulated ? <Badge tone="warning">simulated</Badge> : <span className="text-muted">{r.source}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </Page>
  );
}

interface Period { period: string; success: number; failed: number; hours: number }
interface Stats {
  totals: { average_hours?: number | null; longest_hours?: number | null; total: number; success: number; failed: number; cancelled: number; unknown: number; hours: number; grams: number; success_rate: number | null };
  weekly: Period[]; monthly: Period[]; top: { name: string; count: number }[];
  weekdays?: number[]; problems?: { name: string; state: string; error: string | null; started_at: number }[];
}

const hours = (rows: Period[] = []) => rows.map((p) => ({ label: p.period, amount: p.hours, note: `${p.hours.toFixed(1)} h · ${p.success} successful, ${p.failed} failed` }));

export function Analytics() {
  const simulating = !!useStore().live.status?.simulated;
  const [picked, setWhich] = useState<'real' | 'sim' | null>(null);
  const which = picked ?? (simulating ? 'sim' : 'real');
  const { data } = useData<Stats>(`/analytics?simulated=${which === 'sim'}`, 30000);
  const s = data?.totals;
  const outcomes = s ? ([['Successful', s.success, 'var(--good)', Check], ['Failed', s.failed, 'var(--critical)', X], ['Cancelled', s.cancelled, 'var(--muted)', CircleStop], ['Unknown', s.unknown, 'var(--warning)', CircleHelp]] as const) : [];
  const top = data?.top ?? [];
  return (
    <Page title="Analytics" description={which === 'sim' ? 'Simulated prints only. None of this happened on a printer.' : 'Real prints only.'} actions={
      <Segmented label="Data" value={which} onChange={setWhich} options={[['real', 'Real prints'], ['sim', 'Simulated']]} />}>
      {!s ? <Skeleton className="h-24" /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([['Prints', s.total, undefined], ['Success rate', value(s.success_rate, '%'), 'successful ÷ (successful + failed)'], ['Printing hours', s.hours.toFixed(1), undefined], ['Filament used', `${s.grams.toFixed(0)} g`, 'successful prints with an estimate']] as const).map(([label, amount, sub]) => (
            <Card key={label}><Stat label={label} value={<span className="text-[28px] leading-9">{amount}</span>} sub={sub} /></Card>
          ))}
        </div>
      )}
      {s && !s.total ? <Card><Empty icon={BarChart3} title="No finished prints yet">Charts appear after the first {which === 'sim' ? 'simulated' : 'real'} print finishes.</Empty></Card> : data && s && (
        <>
          <Card title="Outcomes">
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={outcomes.map(([l, n]) => `${l} ${n}`).join(', ')}>
              {outcomes.filter((o) => o[1]).map(([label, n, color]) => <span key={label} style={{ flexGrow: n, background: color }} />)}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
              {outcomes.map(([label, n, color, Icon]) => <li key={label} className="flex items-center gap-1.5"><Icon size={13} style={{ color }} aria-hidden />{label}<b className="tabular-nums">{n}</b></li>)}
            </ul>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Printing hours by week"><BarChart label="Printing hours by week" unit="h" rows={hours(data.weekly)} /></Card>
            <Card title="Printing hours by month"><BarChart label="Printing hours by month" unit="h" rows={hours(data.monthly)} /></Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Print length">
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Average" value={s.average_hours == null ? '—' : duration(s.average_hours * 3600)} sub="successful prints" />
                <Stat label="Longest" value={s.longest_hours == null ? '—' : duration(s.longest_hours * 3600)} sub="successful prints" />
              </div>
            </Card>
            <Card title="Prints by weekday">
              <BarChart label="Prints by weekday" unit="" rows={(data.weekdays ?? []).map((count, i) => ({ label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i], amount: count, note: `${count} prints` }))} />
            </Card>
          </div>
          {!!data.problems?.length && (
            <Card title="Recent problems">
              <ul className="divide-rows text-[13px]">
                {data.problems.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 py-1.5">
                    <Result state={p.state} />
                    <span className="min-w-0 flex-1 truncate">{jobName(p.name)}{p.error && <span className="text-muted"> · {p.error}</span>}</span>
                    <span className="text-xs text-muted">{when(p.started_at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Most printed">
            <ul className="space-y-2 text-[13px]">
              {top.map((t) => (
                <li key={t.name} className="flex items-center gap-3"><span className="w-48 shrink-0 truncate" title={t.name}>{t.name}</span>
                  <span className="h-2 flex-1"><span className="block h-full rounded-r" style={{ width: `${(100 * t.count) / Math.max(1, ...top.map((x) => x.count))}%`, background: 'var(--series-1)' }} /></span>
                  <span className="w-10 shrink-0 text-right tabular-nums text-muted">{t.count}×</span></li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </Page>
  );
}
