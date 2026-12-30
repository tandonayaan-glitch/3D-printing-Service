import { useId } from 'react';
import type { Telemetry } from '../lib/types';

/** An original front-view drawing of an A1-style bed slinger with an AMS lite beside it.
 *  Toolhead height follows print progress; colours follow the reported spools. */
export function PrinterArt({ t, online, className = '' }: { t?: Telemetry | null; online: boolean; className?: string }) {
  const clip = useId();
  const printing = online && t?.gcode_state === 'RUNNING';
  const active = online && !!t && (t.busy || t.gcode_state === 'FINISH');
  const progress = active ? Math.min(100, t?.gcode_state === 'FINISH' ? 100 : t?.progress ?? 0) / 100 : 0;
  const colour = t?.trays.find((x) => x.id === t.active_tray)?.color ?? 'var(--accent)';
  const slots = (t?.trays ?? []).filter((x) => x.id !== 254).slice(0, 4);
  const bedY = 176;
  const top = bedY - 62 * progress;          // top of the part
  const gantry = active ? top - 27 : 62;     // the nozzle tip is 22 below the gantry
  const hot = online && (t?.nozzle_temp ?? 0) > 60;
  const frame = 'var(--line-strong)';
  return (
    <svg viewBox="0 0 340 226" className={className} role="img" aria-label={online ? `Printer, ${t?.gcode_state ?? 'state unknown'}` : 'Printer, offline'} opacity={online ? 1 : 0.55}>
      <ellipse cx="135" cy="214" rx="125" ry="7" fill="var(--text)" opacity="0.08" />
      {/* base */}
      <rect x="34" y="186" width="204" height="24" rx="7" fill="var(--panel-2)" stroke={frame} strokeWidth="1.5" />
      <rect x="192" y="191" width="34" height="13" rx="2.5" fill="#101014" />
      {online && <rect x="196" y="195" width={6 + 20 * progress} height="3" rx="1.5" fill="var(--accent)" />}
      <circle cx="48" cy="198" r="2.5" fill={online ? 'var(--good)' : 'var(--critical)'} />
      {/* uprights */}
      {[44, 216].map((x) => <rect key={x} x={x} y="26" width="12" height="162" rx="3" fill="var(--panel-2)" stroke={frame} strokeWidth="1.5" />)}
      <rect x="44" y="22" width="184" height="9" rx="4" fill="var(--panel-2)" stroke={frame} strokeWidth="1.5" />
      {/* bed */}
      <rect x="66" y={bedY} width="140" height="6" rx="2" fill="#3f3f46" />
      <rect x="70" y={bedY + 6} width="132" height="4" rx="2" fill={frame} />
      {/* the part, revealed from the bed up */}
      <clipPath id={clip}><rect x="90" y={top} width="92" height={bedY - top} /></clipPath>
      <path d={`M108 ${bedY} C 98 ${bedY - 18}, 100 ${bedY - 36}, 120 ${bedY - 46} C 126 ${bedY - 50}, 124 ${bedY - 58}, 121 ${bedY - 62} L 151 ${bedY - 62} C 148 ${bedY - 58}, 146 ${bedY - 50}, 152 ${bedY - 46} C 172 ${bedY - 36}, 174 ${bedY - 18}, 164 ${bedY} Z`}
        fill={colour} clipPath={`url(#${clip})`} />
      {/* gantry and toolhead */}
      <g style={{ transform: `translateY(${gantry}px)`, transition: 'transform 0.8s ease' }}>
        <rect x="50" y="-6" width="172" height="9" rx="3" fill={frame} />
        <g className={printing ? 'toolhead-moving' : ''}>
          <rect x="118" y="-16" width="36" height="30" rx="7" fill="var(--panel)" stroke={frame} strokeWidth="1.5" />
          <circle cx="136" cy="-2" r="7.5" fill="var(--panel-2)" stroke={frame} />
          <path d="M129 14 h14 l-4.5 8 h-5 z" fill={hot ? '#f97316' : '#71717a'} />
          {online && t?.light_on && <circle cx="148" cy="9" r="2.5" fill="#fde68a" />}
        </g>
      </g>
      {/* AMS lite: four spools on a stand */}
      <path d="M284 196 L284 58 M262 204 h44" stroke={frame} strokeWidth="6" strokeLinecap="round" fill="none" />
      {[0, 1, 2, 3].map((i) => {
        const cx = i % 2 ? 308 : 262, cy = i < 2 ? 70 : 128;
        const tray = slots[i];
        const loaded = tray && t?.active_tray === tray.id;
        return (
          <g key={i}>
            <path d={`M284 ${cy} L${cx} ${cy}`} stroke={frame} strokeWidth="4" />
            <circle cx={cx} cy={cy} r="21" fill="var(--panel-2)" stroke={loaded ? 'var(--accent)' : frame} strokeWidth={loaded ? 2.5 : 1.5} />
            {tray?.color && <circle cx={cx} cy={cy} r="14" fill="none" stroke={tray.color} strokeWidth="9" />}
            <circle cx={cx} cy={cy} r="5" fill="var(--panel)" stroke={frame} />
          </g>
        );
      })}
    </svg>
  );
}
