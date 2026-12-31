import { useId } from 'react';
import type { Tray } from '../lib/types';

/** One spool seen slightly from the side: flange, wound filament, hub. */
export function SpoolShape({ cx, cy, r, color, active = false }: { cx: number; cy: number; r: number; color: string | null; active?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <g>
      <defs>
        <radialGradient id={`w${id}`} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.4" />
        </radialGradient>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4f4f5" /><stop offset="0.5" stopColor="#a1a1aa" /><stop offset="1" stopColor="#52525b" />
        </linearGradient>
      </defs>
      {active && <circle cx={cx} cy={cy} r={r * 1.16} fill="none" stroke="var(--accent)" strokeWidth={r * 0.09} />}
      {/* back flange, offset to give the spool depth */}
      <circle cx={cx + r * 0.14} cy={cy} r={r} fill="#3f3f46" />
      <circle cx={cx} cy={cy} r={r} fill={`url(#f${id})`} />
      <circle cx={cx} cy={cy} r={r * 0.9} fill="#18181b" />
      {color ? (
        <>
          <circle cx={cx} cy={cy} r={r * 0.84} fill={color} />
          {[0.76, 0.68, 0.6, 0.52].map((k) => <circle key={k} cx={cx} cy={cy} r={r * k} fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth={r * 0.018} />)}
          <circle cx={cx} cy={cy} r={r * 0.84} fill={`url(#w${id})`} />
        </>
      ) : <circle cx={cx} cy={cy} r={r * 0.84} fill="none" stroke="#52525b" strokeDasharray="3 3" />}
      <circle cx={cx} cy={cy} r={r * 0.42} fill={`url(#f${id})`} />
      {[0, 120, 240].map((a) => <circle key={a} cx={cx + r * 0.25 * Math.cos((a * Math.PI) / 180)} cy={cy + r * 0.25 * Math.sin((a * Math.PI) / 180)} r={r * 0.085} fill="#27272a" />)}
      <circle cx={cx} cy={cy} r={r * 0.11} fill="#18181b" stroke="#71717a" strokeWidth={r * 0.03} />
      <path d={`M ${cx - r * 0.7} ${cy - r * 0.35} A ${r * 0.8} ${r * 0.8} 0 0 1 ${cx - r * 0.25} ${cy - r * 0.76}`} fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth={r * 0.05} strokeLinecap="round" />
    </g>
  );
}

export const AMS_SPOTS = [[-44, -44], [44, -44], [-44, 44], [44, 44]] as const;

/** An original drawing of an AMS-lite-style holder: four spools on arms around a hub. */
export function AmsUnit({ x, y, trays, active, onPick }: { x: number; y: number; trays: Tray[]; active: number | null; onPick?: (tray: Tray) => void }) {
  const slots = trays.filter((t) => t.id !== 254).slice(0, 4);
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="124" rx="52" ry="8" fill="#000" opacity="0.2" />
      <path d="M -34 122 h68 l-7 -12 h-54 z" fill="#3f3f46" />
      <rect x="-7" y="0" width="14" height="112" rx="6" fill="#52525b" />
      <rect x="-3" y="4" width="3" height="104" rx="1.5" fill="#a1a1aa" opacity="0.5" />
      {AMS_SPOTS.map(([dx, dy], i) => <path key={i} d={`M0 0 L${dx} ${dy}`} stroke="#52525b" strokeWidth="11" strokeLinecap="round" />)}
      {AMS_SPOTS.map(([dx, dy], i) => {
        const tray = slots[i];
        return (
          <g key={i} onClick={tray && onPick ? () => onPick(tray) : undefined} style={onPick && tray ? { cursor: 'pointer' } : undefined}
            role={onPick && tray ? 'button' : undefined} aria-label={onPick && tray ? `Slot ${i + 1}` : undefined}>
            <SpoolShape cx={dx} cy={dy} r={36} color={tray?.color ?? null} active={!!tray && active === tray.id} />
            <circle cx={dx + (dx < 0 ? -28 : 28)} cy={dy + (dy < 0 ? -26 : 26)} r="9" fill="var(--panel)" stroke="var(--line-strong)" />
            <text x={dx + (dx < 0 ? -28 : 28)} y={dy + (dy < 0 ? -26 : 26) + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text)">{i + 1}</text>
          </g>
        );
      })}
      {/* feeder hub */}
      <circle r="17" fill="#27272a" stroke="#71717a" strokeWidth="1.5" />
      <circle r="8" fill="#18181b" />
      <circle r="3" fill="var(--accent)" />
    </g>
  );
}
