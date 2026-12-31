import { PointerEvent, useRef, useState } from 'react';
import { dragDistance, type Axis } from '../lib/drag';
import { Card } from './ui';

const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
const LIMIT = { x: 100, y: 45, z: 60 };  // how far the drawing shifts, not the printer
const NAMES = { x: 'toolhead (X)', y: 'bed (Y)', z: 'gantry (Z)' };

/**
 * A front view of the printer whose parts can be dragged. Letting go sends one
 * jog. The drawing only remembers moves made here: the printer reports no position.
 */
export function DragPrinter({ disabled, move }: { disabled: boolean; move: (axis: Axis, distance: number) => Promise<boolean> }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ axis: Axis; x: number; y: number; distance: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0, z: 0 });

  const point = (e: PointerEvent) => {
    const matrix = svg.current!.getScreenCTM()!.inverse();
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix);
  };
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
    if (distance && !disabled && await move(axis, distance)) {
      setOffset((o) => ({ ...o, [axis]: clamp(o[axis] + distance, LIMIT[axis]) }));
    }
  };

  const shown = { ...offset };
  if (drag) shown[drag.axis] = clamp(offset[drag.axis] + drag.distance, LIMIT[drag.axis]);
  const railY = 130 - shown.z;
  const lit = (axis: Axis) => (drag?.axis === axis ? 'var(--accent)' : 'var(--line-strong)');

  return (
    <Card title="Drag to move" description="Drag the toolhead, the bed or the gantry, then let go.">
      <svg ref={svg} viewBox="0 0 420 330" className="mx-auto block w-full max-w-xl select-none" style={{ touchAction: 'none' }} role="group" aria-label="Printer diagram"
        onPointerMove={(e) => { if (drag) { const p = point(e); setDrag({ ...drag, distance: dragDistance(drag.axis, p.x - drag.x, p.y - drag.y) }); } }}
        onPointerUp={() => void release()} onPointerCancel={() => setDrag(null)}>
        {/* frame */}
        {[52, 344].map((x) => <rect key={x} x={x} y={30} width={24} height={220} rx={6} fill="var(--panel-2)" stroke="var(--line-strong)" />)}
        <rect x={52} y={30} width={316} height={16} rx={6} fill="var(--panel-2)" stroke="var(--line-strong)" />
        <rect x={40} y={244} width={340} height={18} rx={8} fill="var(--panel-2)" stroke="var(--line-strong)" />
        {/* bed: down the screen is forward */}
        <g transform={`translate(0 ${shown.y * 0.8})`} {...handle('y')}>
          <path d="M112 226 H308 L338 282 H82 Z" fill="#4a4c51" stroke={lit('y')} strokeWidth={4} />
          <rect x={190} y={282} width={40} height={9} rx={3} fill="#4a4c51" />
          <text x={210} y={262} textAnchor="middle" fontSize={13} fill="#fff" pointerEvents="none">↕ Bed (Y)</text>
        </g>
        {/* gantry */}
        <g {...handle('z')}>
          <rect x={30} y={railY} width={360} height={22} rx={6} fill="var(--panel)" stroke={lit('z')} strokeWidth={3} />
          <text x={36} y={railY + 15} fontSize={11} fill="var(--muted)" pointerEvents="none">↕ Z</text>
          <text x={384} y={railY + 15} fontSize={11} textAnchor="end" fill="var(--muted)" pointerEvents="none">Z ↕</text>
        </g>
        {/* toolhead */}
        <g transform={`translate(${210 + shown.x} ${railY})`} {...handle('x')}>
          <rect x={-30} y={-16} width={60} height={62} rx={12} fill="var(--panel)" stroke={lit('x')} strokeWidth={3} />
          <circle cx={0} cy={10} r={13} fill="#111216" />
          <circle cx={0} cy={10} r={8} fill="none" stroke="#e5b80b" strokeWidth={3} />
          <path d="M-9 46 H9 L2 60 H-2 Z" fill="#c99a45" />
          <text x={0} y={39} textAnchor="middle" fontSize={11} fill="var(--muted)" pointerEvents="none">↔ X</text>
        </g>
      </svg>
      <p className="mt-2 text-center text-sm font-semibold tabular-nums" role="status">
        {drag?.distance ? `${drag.axis.toUpperCase()} ${drag.distance > 0 ? '+' : ''}${drag.distance} mm, let go to move` : disabled ? 'Movement is unavailable right now' : 'Ready to drag'}
      </p>
      <p className="mt-1 text-center text-xs text-muted">One move per drag, up to 50 mm. A sent move cannot be cancelled. The drawing is not the real position: the A1 does not report it.</p>
    </Card>
  );
}
