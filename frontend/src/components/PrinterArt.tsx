import { useId } from 'react';
import type { Telemetry } from '../lib/types';
import { AMS_SPOTS, AmsUnit } from './AmsLite';

const vase = (bed: number) => `M 122 ${bed} C 108 ${bed - 20}, 110 ${bed - 42}, 134 ${bed - 54} C 141 ${bed - 58}, 139 ${bed - 68}, 134 ${bed - 74}
  L 170 ${bed - 74} C 165 ${bed - 68}, 163 ${bed - 58}, 170 ${bed - 54} C 194 ${bed - 42}, 196 ${bed - 20}, 182 ${bed} Z`;

/** An original drawing of an A1-style bed slinger with an AMS lite beside it.
 *  Toolhead height follows print progress; colours follow the reported spools. */
export function PrinterArt({ t, online, className = '' }: { t?: Telemetry | null; online: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  const url = (name: string) => `url(#${name}${id})`;
  const printing = online && t?.gcode_state === 'RUNNING';
  const active = online && !!t && (t.busy || t.gcode_state === 'FINISH');
  const progress = active ? Math.min(100, t?.gcode_state === 'FINISH' ? 100 : t?.progress ?? 0) / 100 : 0;
  const colour = t?.trays.find((x) => x.id === t.active_tray)?.color ?? '#10b981';
  const slots = (t?.trays ?? []).filter((x) => x.id !== 254).slice(0, 4);
  const activeSlot = slots.findIndex((x) => x.id === t?.active_tray);
  const bed = 196;
  const top = bed - 74 * progress;
  const gantry = active ? top - 34 : 74; // the nozzle tip sits 30 below the rail
  const hot = online && (t?.nozzle_temp ?? 0) > 60;
  const bedHot = online && (t?.bed_temp ?? 0) > 40;
  const AMS_X = 368, AMS_Y = 112;

  return (
    <svg viewBox="0 0 458 270" className={className} role="img" aria-label={online ? `Printer, ${t?.gcode_state ?? 'state unknown'}` : 'Printer, offline'} opacity={online ? 1 : 0.55}>
      <defs>
        <linearGradient id={`metal${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#d4d4d8" /><stop offset="0.35" stopColor="#f4f4f5" /><stop offset="0.7" stopColor="#a1a1aa" /><stop offset="1" stopColor="#71717a" /></linearGradient>
        <linearGradient id={`rail${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4f4f5" /><stop offset="0.5" stopColor="#b4b4bb" /><stop offset="1" stopColor="#71717a" /></linearGradient>
        <linearGradient id={`body${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#52525b" /><stop offset="1" stopColor="#202024" /></linearGradient>
        <linearGradient id={`head${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fafafa" /><stop offset="0.6" stopColor="#d4d4d8" /><stop offset="1" stopColor="#8b8b93" /></linearGradient>
        <linearGradient id={`pei${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8a7442" /><stop offset="0.5" stopColor="#b59a5b" /><stop offset="1" stopColor="#6f5c33" /></linearGradient>
        <linearGradient id={`part${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#000" stopOpacity="0.35" /><stop offset="0.35" stopColor="#fff" stopOpacity="0.3" /><stop offset="1" stopColor="#000" stopOpacity="0.45" /></linearGradient>
        <radialGradient id={`glow${id}`}><stop offset="0" stopColor="#fb923c" stopOpacity="0.9" /><stop offset="1" stopColor="#fb923c" stopOpacity="0" /></radialGradient>
        <radialGradient id={`floor${id}`}><stop offset="0" stopColor="#000" stopOpacity="0.45" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        <pattern id={`grain${id}`} width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="0.7" fill="#fff" opacity="0.18" /><circle cx="3.6" cy="3.6" r="0.6" fill="#000" opacity="0.22" /></pattern>
        <pattern id={`layers${id}`} width="4" height="2.4" patternUnits="userSpaceOnUse"><rect width="4" height="0.8" fill="#000" opacity="0.22" /></pattern>
        <clipPath id={`grown${id}`}><rect x="90" y={top} width="130" height={bed - top + 1} /></clipPath>
      </defs>

      <ellipse cx="152" cy="254" rx="150" ry="14" fill={url('floor')} />

      {/* uprights with lead screws */}
      {[48, 244].map((x) => (
        <g key={x}>
          <rect x={x} y="34" width="16" height="188" rx="4" fill={url('metal')} />
          <rect x={x + 6.5} y="42" width="3" height="172" rx="1.5" fill="#3f3f46" />
          {Array.from({ length: 28 }, (_, i) => <path key={i} d={`M${x + 5.5} ${46 + i * 6} l5 2.5`} stroke="#a1a1aa" strokeWidth="1" />)}
          <rect x={x - 3} y="26" width="22" height="12" rx="4" fill={url('body')} />
        </g>
      ))}
      <rect x="56" y="24" width="196" height="11" rx="5" fill={url('rail')} />

      {/* base: top face, front face, screen, feet */}
      <path d="M34 214 L52 200 H256 L274 214 Z" fill="#3f3f46" />
      <rect x="34" y="214" width="240" height="30" rx="9" fill={url('body')} />
      <rect x="36" y="216" width="236" height="2" rx="1" fill="#fff" opacity="0.18" />
      <g>
        <rect x="200" y="219" width="62" height="20" rx="4" fill="#09090b" stroke="#52525b" />
        <rect x="204" y="223" width="26" height="3" rx="1.5" fill="#e4e4e7" opacity={online ? 0.9 : 0.15} />
        <rect x="204" y="230" width="54" height="3" rx="1.5" fill="#3f3f46" />
        {online && <rect x="204" y="230" width={Math.max(2, 54 * progress)} height="3" rx="1.5" fill="var(--accent)" />}
        {online && <circle cx="252" cy="225" r="2.5" fill={t?.gcode_state === 'PAUSE' ? '#fbbf24' : '#34d399'} />}
      </g>
      <circle cx="50" cy="229" r="3" fill={online ? '#34d399' : '#f87171'} />
      {[62, 80, 98].map((x) => <rect key={x} x={x} y="227" width="12" height="4" rx="2" fill="#18181b" />)}
      <rect x="44" y="244" width="24" height="6" rx="3" fill="#18181b" /><rect x="240" y="244" width="24" height="6" rx="3" fill="#18181b" />

      {/* bed in perspective: carriage, heater, textured plate */}
      <rect x="138" y="202" width="28" height="9" rx="2" fill="#27272a" />
      <path d="M78 206 L98 186 H208 L228 206 Z" fill="#27272a" />
      <path d="M82 203 L100 185 H206 L224 203 Z" fill={url('pei')} />
      <path d="M82 203 L100 185 H206 L224 203 Z" fill={url('grain')} />
      <path d="M82 203 H224" stroke={bedHot ? '#fb923c' : '#52525b'} strokeWidth="3" strokeLinecap="round" />

      {/* the part, revealed from the plate up, with layer lines */}
      <g clipPath={url('grown')}>
        <path d={vase(bed)} fill={colour} />
        <path d={vase(bed)} fill={url('part')} />
        <path d={vase(bed)} fill={url('layers')} />
      </g>

      {/* gantry, carriages, toolhead */}
      <g style={{ transform: `translateY(${gantry}px)`, transition: 'transform 0.8s ease' }}>
        <rect x="56" y="-8" width="196" height="13" rx="4" fill={url('rail')} />
        <rect x="60" y="-3" width="188" height="3" rx="1.5" fill="#52525b" />
        {[44, 240].map((x) => <rect key={x} x={x} y="-12" width="24" height="21" rx="5" fill={url('body')} />)}
        <g className={printing ? 'toolhead-moving' : ''}>
          <path d="M152 -26 C 156 -52, 190 -60, 210 -46" fill="none" stroke="#e4e4e7" strokeOpacity="0.75" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="130" y="-26" width="44" height="40" rx="9" fill={url('head')} stroke="#71717a" />
          <rect x="135" y="-22" width="34" height="7" rx="3" fill="#3f3f46" />
          <circle cx="152" cy="-1" r="10" fill="#27272a" />
          {[0, 72, 144, 216, 288].map((a) => <path key={a} d="M152 -1 q 6 -3 7 -8 q -6 0 -7 8" fill="#71717a" transform={`rotate(${a} 152 -1)`} />)}
          <circle cx="152" cy="-1" r="2.5" fill="#d4d4d8" />
          <rect x="142" y="14" width="20" height="7" rx="2" fill="#52525b" />
          <path d="M147 21 h10 l-3.5 9 h-3 z" fill={hot ? '#fb923c' : '#a1a1aa'} />
          {hot && <circle cx="152" cy="30" r="9" fill={url('glow')} />}
          {online && t?.light_on && <><circle cx="168" cy="10" r="2.5" fill="#fef08a" /><path d="M164 12 L186 52 H142 Z" fill="#fef08a" opacity="0.07" /></>}
        </g>
      </g>

      {/* filament from the loaded slot to the hub and on to the toolhead */}
      {activeSlot >= 0 && online && (
        <path d={`M ${AMS_X + AMS_SPOTS[activeSlot][0] * 0.62} ${AMS_Y + AMS_SPOTS[activeSlot][1] * 0.62} L ${AMS_X} ${AMS_Y}`} stroke={colour} strokeWidth="3.5" strokeLinecap="round" />
      )}
      <AmsUnit x={AMS_X} y={AMS_Y} trays={t?.trays ?? []} active={t?.active_tray ?? null} />
      <path d={`M ${AMS_X - 12} ${AMS_Y + 10} C 306 190, 320 6, 210 ${gantry - 46}`} fill="none" stroke="#e4e4e7" strokeOpacity="0.55" strokeWidth="2.5" />
    </svg>
  );
}
