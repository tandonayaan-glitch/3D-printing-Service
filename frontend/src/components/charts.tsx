import { useState } from 'react';

export interface Series { label: string; color: string; values: (number | null)[]; dashed?: boolean }

/** Small single-axis line chart with a hover readout. */
export function LineChart({ series, times, unit, max }: { series: Series[]; times: number[]; unit: string; max?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (times.length < 2) return <p className="py-6 text-center text-sm text-muted">Not enough samples yet.</p>;
  const top = max ?? Math.max(10, ...series.flatMap((s) => s.values.map((v) => v ?? 0))) * 1.1;
  const W = 600, H = 160, start = times[0], span = times[times.length - 1] - start || 1;
  const x = (i: number) => ((times[i] - start) / span) * W;
  const y = (v: number) => H - (v / top) * H;
  const path = (s: Series) => s.values.map((v, i) =>
    v === null ? '' : `${i && s.values[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const index = hover ?? times.length - 1;
  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-3 text-xs">
        {series.map((s) => (
          <span key={s.label} className="flex items-center gap-1">
            <i className="inline-block h-0.5 w-4" style={{ background: s.color, opacity: s.dashed ? 0.6 : 1 }} />
            {s.label}: <b className="tabular-nums">{s.values[index] ?? '—'}{unit}</b>
          </span>
        ))}
        <span className="ml-auto text-muted">{new Date(times[index] * 1000).toLocaleTimeString()}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" preserveAspectRatio="none" role="img"
        aria-label={series.map((s) => s.label).join(', ')}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const t = start + ((e.clientX - box.left) / box.width) * span;
          setHover(times.reduce((best, v, i) => (Math.abs(v - t) < Math.abs(times[best] - t) ? i : best), 0));
        }}>
        {[0, 0.5, 1].map((f) => <line key={f} x1={0} x2={W} y1={f * H} y2={f * H} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
        {series.map((s) => <path key={s.label} d={path(s)} fill="none" stroke={s.color} strokeWidth={2}
          strokeDasharray={s.dashed ? '5 4' : undefined} opacity={s.dashed ? 0.6 : 1} vectorEffect="non-scaling-stroke" />)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--muted)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="text-right text-xs text-muted">scale 0–{Math.round(top)}{unit}</div>
    </div>
  );
}
