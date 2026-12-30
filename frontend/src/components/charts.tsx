import { useState } from 'react';

export interface Series { label: string; color: string; values: (number | null)[]; dashed?: boolean }

const linePath = (values: (number | null)[], x: (i: number) => number, y: (v: number) => number) =>
  values.map((v, i) => (v === null ? '' : `${i && values[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');

/** A tiny trend with no axes, for use beside a number that states the value. */
export function Sparkline({ values, color, label, height = 34 }: { values: (number | null)[]; color: string; label: string; height?: number }) {
  if (values.filter((v) => v !== null).length < 2) return <div style={{ height }} />;
  const numbers = values.filter((v): v is number => v !== null);
  const low = Math.min(...numbers), span = Math.max(8, Math.max(...numbers) - low);
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={label}>
      <path d={linePath(values, (i) => (i / (values.length - 1)) * 100, (v) => 27 - ((v - low) / span) * 24)} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Single-axis line chart with a crosshair readout. */
export function LineChart({ series, times, unit, max, title }: { series: Series[]; times: number[]; unit: string; max?: number; title?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (times.length < 2) {
    return <div><div className="text-[13px] font-medium">{title}</div><p className="py-10 text-center text-[13px] text-muted">Not enough samples yet.</p></div>;
  }
  const top = max ?? Math.ceil(Math.max(10, ...series.flatMap((s) => s.values.map((v) => v ?? 0))) / 50) * 50;
  const W = 600, H = 160, start = times[0], span = times[times.length - 1] - start || 1;
  const x = (i: number) => ((times[i] - start) / span) * W;
  const y = (v: number) => H - (v / top) * H;
  const index = hover ?? times.length - 1;
  const at = (i: number) => new Date(times[i] * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
        {title && <span className="text-[13px] font-medium">{title}</span>}
        {series.map((s) => (
          <span key={s.label} className="flex items-center gap-1.5 text-muted">
            <svg width="14" height="3" aria-hidden><line x1="0" x2="14" y1="1.5" y2="1.5" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 3' : undefined} /></svg>
            {s.label} <b className="tabular-nums text-ink">{s.values[index] ?? '—'}{unit}</b>
          </span>
        ))}
        <span className="ml-auto tabular-nums text-muted">{at(index)}</span>
      </figcaption>
      <div className="flex gap-2">
        <div className="flex h-36 flex-col justify-between text-right text-[10px] tabular-nums text-muted" aria-hidden><span>{top}</span><span>{top / 2}</span><span>0</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-36 min-w-0 flex-1 overflow-visible" preserveAspectRatio="none" role="img"
          aria-label={`${title ?? ''} ${series.map((s) => s.label).join(', ')}`}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const t = start + ((e.clientX - box.left) / box.width) * span;
            setHover(times.reduce((best, v, i) => (Math.abs(v - t) < Math.abs(times[best] - t) ? i : best), 0));
          }}>
          <rect width={W} height={H} fill="transparent" />
          {[0, 0.5, 1].map((f) => <line key={f} x1={0} x2={W} y1={f * H} y2={f * H} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
          {series.map((s) => <path key={s.label} d={linePath(s.values, x, y)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round"
            strokeDasharray={s.dashed ? '5 4' : undefined} opacity={s.dashed ? 0.7 : 1} vectorEffect="non-scaling-stroke" />)}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--muted)" vectorEffect="non-scaling-stroke" />}
        </svg>
      </div>
      <div className="mt-1 flex justify-between pl-7 text-[10px] tabular-nums text-muted" aria-hidden><span>{at(0)}</span><span>{at(times.length - 1)}</span></div>
    </figure>
  );
}

/** Vertical bars, one series, with a hover readout. */
export function BarChart({ rows, unit, label }: { rows: { label: string; amount: number; note: string }[]; unit: string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, Math.ceil(Math.max(...rows.map((r) => r.amount))));
  const index = hover ?? rows.length - 1;
  return (
    <figure role="group" aria-label={label}>
      <p className="mb-2 min-h-5 text-xs text-muted"><b className="text-ink">{rows[index]?.label}</b> · {rows[index]?.note}</p>
      <div className="flex gap-2">
        <div className="flex h-36 flex-col justify-between text-right text-[10px] tabular-nums text-muted" aria-hidden><span>{max}{unit}</span><span>0</span></div>
        <div className="flex h-36 min-w-0 flex-1 items-end justify-around gap-0.5 border-b border-line" onPointerLeave={() => setHover(null)}>
          {rows.map((r, i) => (
            <button key={r.label} type="button" className="group flex h-full min-w-0 flex-1 cursor-default items-end justify-center" aria-label={`${r.label}: ${r.note}`}
              onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)}>
              <span className="w-full max-w-7 rounded-t" style={{ height: `${Math.max(r.amount ? 2 : 0, (100 * r.amount) / max)}%`, background: 'var(--series-1)', opacity: hover === null || hover === i ? 1 : 0.55 }} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-8 text-[10px] text-muted" aria-hidden><span>{rows[0]?.label}</span><span>{rows[rows.length - 1]?.label}</span></div>
    </figure>
  );
}
