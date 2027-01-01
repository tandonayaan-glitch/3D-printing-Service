import { hitPlan } from '../lib/clear';

/** A side view, to scale: your model, and the height the rail will meet it. */
export function HitDiagram({ height, custom }: { height: number; custom: number | null }) {
  const plan = hitPlan(height, custom);
  const y = (mm: number) => 128 - (mm * 116) / Math.max(height, 40);
  return (
    <div className="tile flex items-center gap-3" role="status">
      <svg viewBox="0 0 120 136" className="h-36 w-32 shrink-0" aria-hidden>
        <defs>
          <linearGradient id="hit-part" x1="0" x2="1"><stop offset="0" stopColor="#0f766e" /><stop offset="0.4" stopColor="#5eead4" /><stop offset="1" stopColor="#0f766e" /></linearGradient>
          <linearGradient id="hit-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4f5f7" /><stop offset="0.5" stopColor="#c3c8d0" /><stop offset="1" stopColor="#8a909a" /></linearGradient>
          <pattern id="hit-layers" width="4" height="3" patternUnits="userSpaceOnUse"><rect width="4" height="0.8" fill="#000" opacity="0.18" /></pattern>
        </defs>
        {/* textured plate on the heated bed */}
        <rect x="6" y="128" width="108" height="4" rx="1" fill="#b8621f" />
        <rect x="6" y="125" width="108" height="4" rx="1" fill="#45474e" />
        <ellipse cx="39" cy="126" rx="24" ry="3" fill="#000" opacity="0.3" />
        <rect x="22" y={y(height)} width="34" height={125 - y(height)} rx="2" fill="url(#hit-part)" />
        <rect x="22" y={y(height)} width="34" height={125 - y(height)} rx="2" fill="url(#hit-layers)" />
        {plan.ok && (
          <g>
            <line x1="4" y1={y(plan.hit)} x2="116" y2={y(plan.hit)} stroke="var(--critical)" strokeWidth="1" strokeDasharray="4 3" />
            {/* the X rail, seen end on, with the nozzle below and in front of it */}
            <g transform={`translate(0 ${y(plan.hit)})`}>
              <rect x="80" y="-13" width="22" height="13" rx="3" fill="url(#hit-metal)" stroke="#5b606a" strokeWidth="0.7" />
              <rect x="85" y="-9" width="12" height="3" rx="1" fill="#3f434b" />
              <rect x="66" y="-8" width="15" height="20" rx="4" fill="url(#hit-metal)" stroke="#5b606a" strokeWidth="0.7" />
              <path d="M69 12 h9 l-3 7 h-3 z" fill="#d4a441" />
              <path d="M62 -4 L56 0 L62 4 Z" fill="var(--critical)" />
            </g>
          </g>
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
