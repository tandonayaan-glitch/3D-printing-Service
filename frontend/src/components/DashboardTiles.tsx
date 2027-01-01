import { Clock3, Scale, Target, Boxes } from 'lucide-react';
import { Link } from 'react-router-dom';
import { value } from '../lib/format';
import { useData } from '../lib/useData';

interface Totals { total: number; success: number; failed: number; hours: number; grams: number; success_rate: number | null }

/** Lifetime figures from the print history. Nothing is estimated when there is none. */
export function DashboardTiles({ simulated }: { simulated: boolean }) {
  const { data } = useData<{ totals: Totals }>(`/analytics?simulated=${simulated}`, 30000);
  const s = data?.totals;
  const kind = simulated ? 'simulated' : 'real';
  const tiles = [
    ['Prints', s ? String(s.total) : '—', s ? `${s.success} good · ${s.failed} failed` : kind, Boxes, '#4f46e5', '#7c3aed'],
    ['Success rate', s ? value(s.success_rate, '%') : '—', `${kind} prints`, Target, '#047857', '#0f766e'],
    ['Printing time', s ? `${s.hours.toFixed(1)} h` : '—', `${kind} prints`, Clock3, '#c2410c', '#b91c1c'],
    ['Filament used', s ? `${s.grams.toFixed(0)} g` : '—', 'where the file says', Scale, '#be185d', '#9d174d'],
  ] as const;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, amount, sub, Icon, from, to]) => (
        <Link key={label} to="/analytics" className="relative overflow-hidden rounded-[22px] p-4 text-white transition hover:-translate-y-0.5 hover:shadow-lg"
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}>
          <Icon size={64} strokeWidth={1.25} className="absolute -bottom-3 -right-2 opacity-20" aria-hidden />
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] opacity-90">{label}</div>
          <div className="mt-0.5 text-[28px] font-semibold leading-9 tracking-[-0.03em] tabular-nums">{amount}</div>
          <div className="text-xs opacity-90">{sub}</div>
        </Link>
      ))}
    </div>
  );
}
