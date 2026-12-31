import { House } from 'lucide-react';
import { PointerEvent, useRef, useState } from 'react';
import { dragDistance, type Axis } from '../lib/drag';
import { Card } from './ui';

export type Position = Record<Axis, number | null>;

const NAMES = { x: 'toolhead (X)', y: 'bed (Y)', z: 'gantry (Z)' };
/** Where each part is drawn for a coordinate; unknown axes are drawn mid-travel. */
const headAt = (x: number) => 210 + (x - 128) * 0.8;
const bedAt = (y: number) => (y - 128) * 0.22;
const railAt = (z: number) => 166 - z * 0.45;

const Metal = ({ id, from, to, across = false }: { id: string; from: string; to: string; across?: boolean }) => (
  <linearGradient id={id} x1="0" y1="0" x2={across ? 0 : 1} y2={across ? 1 : 0}>
    <stop offset="0" stopColor={from} /><stop offset="0.45" stopColor="#f4f5f7" /><stop offset="1" stopColor={to} />
  </linearGradient>
);

/**
 * A front view of the printer whose parts can be dragged. Letting go sends one
 * jog. Positions are followed by the server, not measured by the printer.
 */
export function DragPrinter({ disabled, move, home, position }: {
  disabled: boolean; move: (axis: Axis, distance: number) => Promise<boolean>; home: () => Promise<void>; position?: Position;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ axis: Axis; x: number; y: number; distance: number } | null>(null);

  const point = (e: PointerEvent) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
  const handle = (axis: Axis) => ({
    onPointerDown: (e: PointerEvent) => {
      if (disabled) return;
      e.preventDefault();
      svg.current!.setPointerCapture(e.pointerId);
      const p = point(e);
      setDrag({ axis, x: p.x, y: p.y, distance: 0 });
    },
    className: disabled ? 'cursor-not-allowed' : axis === 'x' ? 'cursor-ew-resize' : 'cursor-ns-resize',
    'aria-label': `Drag the ${NAMES[axis]}`,
  });
  const release = async () => {
    if (!drag) return;
    const { axis, distance } = drag;
    setDrag(null);
    if (distance && !disabled) await move(axis, distance);
  };

  const at = (axis: Axis, middle: number) => (position?.[axis] ?? middle) + (drag?.axis === axis ? drag.distance : 0);
  const headX = headAt(at('x', 128));
  const bedY = bedAt(at('y', 128));
  const railY = railAt(at('z', 100));
  const lit = (axis: Axis) => (drag?.axis === axis ? 'var(--accent)' : 'none');
  const unsure = (axis: Axis) => (position?.[axis] === null || !position ? 0.6 : 1);
  const read = (axis: Axis) => (position?.[axis] === null || !position ? 'unknown' : `${position[axis]} mm`);

  return (
    <Card title="Drag to move" description="Drag the toolhead, the bed or the gantry, then let go."
      actions={<button className="btn-primary" disabled={disabled} onClick={() => void home()}><House size={14} aria-hidden />Home</button>}>
      <svg ref={svg} viewBox="0 0 420 340" className="mx-auto block w-full max-w-xl select-none" style={{ touchAction: 'none' }} role="group" aria-label="Printer diagram"
        onPointerMove={(e) => { if (drag) { const p = point(e); setDrag({ ...drag, distance: dragDistance(drag.axis, p.x - drag.x, p.y - drag.y) }); } }}
        onPointerUp={() => void release()} onPointerCancel={() => setDrag(null)}>
        <defs>
          <Metal id="post" from="#aeb2b9" to="#8e939b" />
          <Metal id="beam" from="#c9ccd2" to="#9aa0a8" across />
          <Metal id="shell" from="#d6d8dd" to="#b4b8bf" />
          <pattern id="plate" width="7" height="7" patternUnits="userSpaceOnUse">
            <rect width="7" height="7" fill="#44464c" /><circle cx="2" cy="2" r="0.9" fill="#6d7078" /><circle cx="5.5" cy="5" r="0.7" fill="#2f3136" />
          </pattern>
        </defs>
        <ellipse cx={210} cy={312} rx={185} ry={14} fill="#000" opacity={0.12} />
        {/* uprights with lead screws, caps and feet */}
        {[52, 344].map((x) => (
          <g key={x}>
            <rect x={x} y={36} width={24} height={224} rx={3} fill="url(#post)" />
            <line x1={x + 12} y1={46} x2={x + 12} y2={246} stroke="#6b7078" strokeWidth={3} strokeDasharray="2 2" />
            <rect x={x - 3} y={26} width={30} height={16} rx={5} fill="#4f535a" />
            <rect x={x - 6} y={236} width={36} height={30} rx={6} fill="#4f535a" />
          </g>
        ))}
        <rect x={76} y={28} width={268} height={13} rx={3} fill="url(#beam)" />
        {/* base */}
        <rect x={30} y={258} width={360} height={30} rx={10} fill="url(#beam)" />
        {[44, 352].map((x) => <rect key={x} x={x} y={286} width={24} height={9} rx={3} fill="#25262a" />)}
        {[150, 262].map((x) => <rect key={x} x={x} y={222} width={8} height={70} rx={3} fill="#2c2e33" />)}
        {/* bed: down the screen is forward */}
        <g transform={`translate(0 ${bedY})`} opacity={unsure('y')} {...handle('y')}>
          <path d="M112 228 H308 L340 284 H80 Z" fill="#c06a2c" transform="translate(0 5)" />
          <path d="M112 228 H308 L340 284 H80 Z" fill="url(#plate)" stroke={lit('y')} strokeWidth={4} />
          <path d="M119 234 H301 L327 278 H93 Z" fill="none" stroke="#8b8f98" strokeWidth={1} opacity={0.6} />
          <rect x={188} y={284} width={44} height={11} rx={3} fill="#3a3c42" />
          <text x={210} y={262} textAnchor="middle" fontSize={12} fill="#fff" pointerEvents="none">↕ Bed (Y)</text>
        </g>
        {/* touchscreen */}
        <g transform="translate(306 280)" pointerEvents="none">
          <rect width={78} height={46} rx={7} fill="url(#shell)" />
          <rect x={6} y={6} width={66} height={34} rx={3} fill="#0b0c0f" />
          <text x={39} y={28} textAnchor="middle" fontSize={11} fill="#8d90ff">A1</text>
        </g>
        {/* gantry: rail and belt */}
        <g transform={`translate(0 ${railY})`} opacity={unsure('z')} {...handle('z')}>
          <rect x={26} y={0} width={368} height={24} rx={4} fill="url(#beam)" stroke={lit('z')} strokeWidth={3} />
          <rect x={40} y={8} width={340} height={7} rx={2} fill="#5d626b" />
          <line x1={40} y1={19} x2={380} y2={19} stroke="#222327" strokeWidth={2.5} strokeDasharray="3 2" />
          {[40, 352].map((x) => <rect key={x} x={x} y={-5} width={36} height={34} rx={6} fill="url(#shell)" />)}
          <text x={58} y={16} fontSize={11} textAnchor="middle" fill="#333" pointerEvents="none">Z ↕</text>
        </g>
        {/* cable and toolhead */}
        <path d={`M356 ${railY} C 356 ${railY - 60}, ${headX + 20} ${railY - 72}, ${headX + 6} ${railY - 18}`} fill="none" stroke="#1b1c20" strokeWidth={5} strokeLinecap="round" pointerEvents="none" />
        <g transform={`translate(${headX} ${railY})`} opacity={unsure('x')} {...handle('x')}>
          <rect x={-8} y={-22} width={28} height={10} rx={3} fill="#4f535a" />
          <rect x={-30} y={-14} width={60} height={58} rx={11} fill="url(#shell)" stroke={lit('x')} strokeWidth={3} />
          <circle cx={0} cy={12} r={15} fill="#17181c" />
          <circle cx={0} cy={12} r={9} fill="none" stroke="#e5b80b" strokeWidth={2.5} />
          {[0, 120, 240].map((a) => <line key={a} x1={0} y1={12} x2={0} y2={4} stroke="#e5b80b" strokeWidth={2.5} transform={`rotate(${a} 0 12)`} />)}
          <rect x={-20} y={44} width={40} height={8} rx={2} fill="#3a3c42" />
          <rect x={-7} y={52} width={14} height={4} fill="#b9bdc4" />
          <path d="M-7 56 H7 L2 62 H-2 Z" fill="#c99a45" />
          <text x={0} y={40} textAnchor="middle" fontSize={10} fill="#444" pointerEvents="none">↔ X</text>
        </g>
      </svg>
      <p className="mt-2 text-center text-sm font-semibold tabular-nums" role="status">
        {drag?.distance ? `${drag.axis.toUpperCase()} ${drag.distance > 0 ? '+' : ''}${drag.distance} mm, let go to move` : `X ${read('x')} · Y ${read('y')} · Z ${read('z')}`}
      </p>
      <p className="mt-1 text-center text-xs text-muted">
        Press Home to set the position. It is worked out from what A1 Studio sends, not measured: moving the printer by hand, from its screen or another app is not seen.
      </p>
    </Card>
  );
}
