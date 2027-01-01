import { hitPlan } from '../lib/clear';

/** A side view, to scale: your model, and the height the rail will meet it. */
export function HitDiagram({ height, custom }: { height: number; custom: number | null }) {
  const plan = hitPlan(height, custom);
  const y = (mm: number) => 128 - (mm * 116) / Math.max(height, 40);
  return (
    <div className="tile flex items-center gap-3" role="status">
      <svg viewBox="0 0 120 136" className="h-32 w-28 shrink-0" aria-hidden>
        <line x1="4" y1="128" x2="116" y2="128" stroke="var(--line-strong)" strokeWidth="4" />
        <rect x="22" y={y(height)} width="34" height={128 - y(height)} rx="3" fill="var(--accent)" opacity="0.35" />
        {plan.ok && (
          <>
            <line x1="56" y1={y(plan.hit)} x2="112" y2={y(plan.hit)} stroke="var(--critical)" strokeWidth="1.5" strokeDasharray="4 3" />
            <circle cx="64" cy={y(plan.hit)} r="6" fill="var(--critical)" />
            <path d={`M108 ${y(plan.hit) - 5} L98 ${y(plan.hit)} L108 ${y(plan.hit) + 5} Z`} fill="var(--critical)" />
          </>
        )}
      </svg>
      {plan.ok ? (
        <dl className="grid flex-1 gap-1.5">
          <div><dt className="label">Rail hits at</dt><dd className="text-lg font-semibold tabular-nums">{plan.hit} mm <span className="text-xs font-normal text-muted">({Math.round((plan.hit / height) * 100)}% of {height} mm)</span></dd></div>
          <div><dt className="label">Nozzle comes down to</dt><dd className="font-semibold tabular-nums">Z {plan.nozzle}</dd></div>
          <div className="text-xs text-muted">Rise to Z 245, go to X 0 · Y 255, down to Z {plan.nozzle}, push to Y 0.</div>
        </dl>
      ) : <p className="flex-1 text-warning">For a {height} mm model the rail can hit between {plan.lowest} and {plan.highest} mm.</p>}
    </div>
  );
}
