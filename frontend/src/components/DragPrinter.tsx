import { House } from 'lucide-react';
import { PointerEvent, useRef, useState } from 'react';
import { dragDistance, project, SCALE, type Axis } from '../lib/drag';
import { Card } from './ui';

export type Position = Record<Axis, number | null>;

const NAMES = { x: 'toolhead (X)', y: 'bed (Y)', z: 'gantry (Z)' };
const BED_TOP = 20;       // height of the plate surface
const POSTS = 160;        // depth of the frame, behind the nozzle
const NOZZLE_DEPTH = 128; // the nozzle never moves front to back; the bed does

const points = (...list: [number, number][]) => list.map((p) => p.join(',')).join(' ');

/** A box in the drawing: front, top and right faces. */
function Block({ x, d, h, w, deep, tall, faces }: { x: number; d: number; h: number; w: number; deep: number; tall: number; faces: [string, string, string] }) {
  return (
    <g stroke="#000" strokeOpacity={0.18} strokeWidth={0.7} strokeLinejoin="round">
      <polygon points={points(project(x, d, h), project(x + w, d, h), project(x + w, d, h + tall), project(x, d, h + tall))} fill={faces[0]} />
      <polygon points={points(project(x, d, h + tall), project(x + w, d, h + tall), project(x + w, d + deep, h + tall), project(x, d + deep, h + tall))} fill={faces[1]} />
      <polygon points={points(project(x + w, d, h), project(x + w, d + deep, h), project(x + w, d + deep, h + tall), project(x + w, d, h + tall))} fill={faces[2]} />
    </g>
  );
}

const SILVER: [string, string, string] = ['url(#alu)', 'url(#alu-top)', 'url(#alu-side)'];
const DARK: [string, string, string] = ['url(#dark)', 'url(#dark-top)', 'url(#dark-side)'];
const shade = (id: string, ...stops: string[]) => (
  <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">{stops.map((colour, i) => <stop key={i} offset={i / (stops.length - 1)} stopColor={colour} />)}</linearGradient>
);
const smooth = { transition: 'transform .35s ease' };

/**
 * The printer seen from the front and a little to one side, with parts that can
 * be dragged. Letting go sends one jog. Positions are followed by the server,
 * not measured by the printer.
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
    className: disabled ? 'cursor-not-allowed' : axis === 'x' ? 'cursor-ew-resize' : axis === 'z' ? 'cursor-ns-resize' : 'cursor-nesw-resize',
    'aria-label': `Drag the ${NAMES[axis]}`,
  });
  const release = async () => {
    if (!drag) return;
    const { axis, distance } = drag;
    setDrag(null);
    if (distance && !disabled) await move(axis, distance);
  };

  const known = (axis: Axis) => position?.[axis] != null;
  // Unknown axes are drawn mid-travel, faded.
  const at = (axis: Axis) => (position?.[axis] ?? (axis === 'z' ? 100 : 128)) + (drag?.axis === axis ? drag.distance : 0);
  const [x, y, z] = [at('x'), at('y'), at('z')];
  const fade = (axis: Axis) => (known(axis) ? 1 : 0.65);
  const lit = (axis: Axis) => (drag?.axis === axis ? 'var(--accent)' : 'none');
  const read = (axis: Axis) => (known(axis) ? `${position![axis]} mm` : 'unknown');

  // Offsets from the drawing's rest position (x 0, bed at y 128, nozzle on the plate).
  const headShift = x * SCALE.x;
  const lift = -z * SCALE.z;
  const forward = y - NOZZLE_DEPTH;
  const bedShift = `translate(${-forward * SCALE.depthX}px, ${forward * SCALE.depthY}px)`;
  const nozzle = project(0, NOZZLE_DEPTH, BED_TOP);
  const rail = BED_TOP + 62; // underside of the X rail when the nozzle touches the plate
  const bed = (bx: number, by: number) => project(bx, by, BED_TOP);

  return (
    <Card title="Drag to move" description="Drag the toolhead, the bed or the gantry, then let go."
      actions={<button className="btn-primary" disabled={disabled} onClick={() => void home()}><House size={14} aria-hidden />Home</button>}>
      <svg ref={svg} viewBox="70 40 560 450" className="mx-auto block max-h-[60vh] w-full max-w-xl select-none" style={{ touchAction: 'none' }} role="group" aria-label="Printer diagram"
        onPointerMove={(e) => {
          if (!drag) return;
          const p = point(e);
          setDrag({ ...drag, distance: dragDistance(drag.axis, p.x - drag.x, p.y - drag.y, position?.[drag.axis] ?? null) });
        }}
        onPointerUp={() => void release()} onPointerCancel={() => setDrag(null)}>
        <defs>
          {shade('alu', '#b7bcc4', '#eef0f4', '#d3d7dd', '#b4b9c1')}
          {shade('alu-top', '#f7f8fa', '#ffffff', '#e4e7ec')}
          {shade('alu-side', '#9aa0a9', '#7f858f')}
          {shade('dark', '#3b3e45', '#5d626b', '#3b3e45')}
          {shade('dark-top', '#6a6f79', '#848a95')}
          {shade('dark-side', '#2c2e34', '#202227')}
          {shade('brass', '#8f6a22', '#f3d27a', '#a97e2c')}
          {shade('steel', '#6b7079', '#e8eaee', '#6b7079')}
          <linearGradient id="sheen" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.16" /><stop offset="0.62" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <pattern id="plate" width="7" height="7" patternUnits="userSpaceOnUse">
            <rect width="7" height="7" fill="#45474e" /><circle cx="2" cy="2" r="0.9" fill="#70737c" /><circle cx="5.5" cy="5" r="0.7" fill="#2f3137" />
          </pattern>
          <radialGradient id="floor"><stop offset="0" stopColor="#000" stopOpacity="0.22" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        </defs>
        <ellipse cx={project(128, 130, -10)[0]} cy={project(128, 130, -10)[1]} rx={250} ry={90} fill="url(#floor)" />

        {/* frame behind the bed */}
        <Block x={-34} d={POSTS} h={-4} w={324} deep={30} tall={18} faces={SILVER} />
        {[-34, 268].map((px) => (
          <g key={px}>
            <Block x={px} d={POSTS} h={14} w={22} deep={24} tall={332} faces={SILVER} />
            <polygon points={points(project(px + 8, POSTS, 30), project(px + 14, POSTS, 30), project(px + 14, POSTS, 336), project(px + 8, POSTS, 336))} fill="url(#steel)" />
            <line x1={project(px + 11, POSTS, 30)[0]} y1={project(px + 11, POSTS, 30)[1]} x2={project(px + 11, POSTS, 336)[0]} y2={project(px + 11, POSTS, 336)[1]} stroke="#3f434b" strokeWidth={6} strokeDasharray="1 3" opacity={0.6} />
            {[52, 188, 324].map((h) => <g key={h}><circle cx={project(px + 4, POSTS, h)[0]} cy={project(px + 4, POSTS, h)[1]} r={2.4} fill="url(#steel)" /><circle cx={project(px + 4, POSTS, h)[0]} cy={project(px + 4, POSTS, h)[1]} r={0.9} fill="#33363d" /></g>)}
            <Block x={px - 3} d={POSTS - 3} h={346} w={28} deep={30} tall={18} faces={DARK} />
            <Block x={px - 4} d={POSTS - 4} h={14} w={30} deep={32} tall={34} faces={DARK} />
          </g>
        ))}
        <Block x={-12} d={POSTS + 2} h={350} w={280} deep={18} tall={12} faces={SILVER} />

        {/* bed axis */}
        <Block x={70} d={-60} h={-6} w={116} deep={300} tall={14} faces={SILVER} />
        {[88, 164].map((rx) => <line key={rx} x1={project(rx, -52, 9)[0]} y1={project(rx, -52, 9)[1]} x2={project(rx, 232, 9)[0]} y2={project(rx, 232, 9)[1]} stroke="#3f434a" strokeWidth={4} strokeLinecap="round" />)}

        <g style={{ ...smooth, transform: bedShift }} opacity={fade('y')} {...handle('y')}>
          <Block x={96} d={96} h={9} w={64} deep={64} tall={6} faces={DARK} />
          <polygon points={points(bed(0, 0), bed(256, 0), bed(256, 256), bed(0, 256))} transform="translate(0 7)" fill="#b8621f" />
          <polygon points={points(bed(0, 0), bed(256, 0), bed(256, 256), bed(0, 256))} fill="url(#plate)" stroke={lit('y') === 'none' ? '#2a2c31' : lit('y')} strokeWidth={drag?.axis === 'y' ? 4 : 1} />
          <polygon points={points(bed(0, 0), bed(256, 0), bed(256, 256), bed(0, 256))} fill="url(#sheen)" pointerEvents="none" />
          {[[8, 8], [248, 8], [248, 248], [8, 248]].map(([bx, by]) => <circle key={`${bx}-${by}`} cx={bed(bx, by)[0]} cy={bed(bx, by)[1]} r={2.6} fill="url(#steel)" />)}
          <polygon points={points(bed(10, 10), bed(246, 10), bed(246, 246), bed(10, 246))} fill="none" stroke="#9499a3" strokeWidth={1} opacity={0.5} />
          <polygon points={points(bed(100, 0), bed(156, 0), bed(156, -16), bed(100, -16))} fill="#3a3c42" />
          <text x={bed(128, 40)[0]} y={bed(128, 40)[1]} textAnchor="middle" fontSize={15} fontWeight={600} fill="#fff" pointerEvents="none">⤢ Bed (Y)</text>
          <text x={bed(236, 236)[0]} y={bed(236, 236)[1]} textAnchor="end" fontSize={11} fill="#d6d8dd" pointerEvents="none">back</text>
          <text x={bed(14, 10)[0]} y={bed(14, 10)[1]} fontSize={11} fill="#d6d8dd" pointerEvents="none">front</text>
        </g>

        {/* touchscreen, front right */}
        <g pointerEvents="none">
          <Block x={226} d={-92} h={-8} w={84} deep={20} tall={46} faces={SILVER} />
          <polygon points={points(project(233, -92, -2), project(303, -92, -2), project(303, -92, 32), project(233, -92, 32))} fill="#0b0c0f" stroke="#2b2e36" strokeWidth={2} strokeLinejoin="round" />
          <text x={project(268, -92, 17)[0]} y={project(268, -92, 17)[1]} textAnchor="middle" fontSize={11} fontWeight={700} fill="#8d90ff">A1 Studio</text>
          <polygon points={points(project(242, -92, 5), project(294, -92, 5), project(294, -92, 9), project(242, -92, 9))} fill="#2b2e36" />
          <polygon points={points(project(242, -92, 5), project(274, -92, 5), project(274, -92, 9), project(242, -92, 9))} fill="#34d399" />
        </g>

        {/* where the nozzle is over the plate */}
        <g style={{ ...smooth, transform: `translateX(${headShift}px)` }} pointerEvents="none">
          <line x1={nozzle[0]} y1={nozzle[1]} x2={nozzle[0]} y2={nozzle[1] + lift} stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="4 4" />
          <ellipse cx={nozzle[0]} cy={nozzle[1]} rx={10} ry={4.5} fill="none" stroke="var(--accent)" strokeWidth={2} />
        </g>

        {/* gantry */}
        <g style={{ ...smooth, transform: `translateY(${lift}px)` }} opacity={fade('z')} {...handle('z')}>
          <Block x={-60} d={NOZZLE_DEPTH + 16} h={rail} w={350} deep={16} tall={26} faces={SILVER} />
          <line x1={project(-52, NOZZLE_DEPTH + 16, rail + 8)[0]} y1={project(-52, NOZZLE_DEPTH + 16, rail + 8)[1]} x2={project(282, NOZZLE_DEPTH + 16, rail + 8)[0]} y2={project(282, NOZZLE_DEPTH + 16, rail + 8)[1]} stroke="#24262b" strokeWidth={3} strokeDasharray="4 2" />
          {[-40, 260].map((px) => <Block key={px} x={px} d={NOZZLE_DEPTH + 10} h={rail - 5} w={36} deep={40} tall={36} faces={SILVER} />)}
          <Block x={-74} d={NOZZLE_DEPTH + 14} h={rail + 2} w={16} deep={18} tall={14} faces={DARK} />
          {drag?.axis === 'z' && <polyline points={points(project(-60, NOZZLE_DEPTH + 16, rail), project(290, NOZZLE_DEPTH + 16, rail))} stroke="var(--accent)" strokeWidth={4} />}
          <text x={project(-22, NOZZLE_DEPTH + 10, rail + 9)[0]} y={project(-22, NOZZLE_DEPTH + 10, rail + 9)[1]} textAnchor="middle" fontSize={13} fontWeight={600} fill="#2b2d33" pointerEvents="none">Z ↕</text>
        </g>

        {/* feed cable from the toolhead to the right upright */}
        <path d={`M ${project(x, NOZZLE_DEPTH + 6, BED_TOP + z + 100).join(' ')} C ${project(x, NOZZLE_DEPTH + 6, BED_TOP + z + 190).join(' ')}, ${project(250, POSTS, BED_TOP + z + 190).join(' ')}, ${project(276, POSTS, BED_TOP + rail - 20 + z).join(' ')}`}
          fill="none" stroke="#3a3d44" strokeWidth={5} strokeLinecap="round" pointerEvents="none" />
        {/* toolhead */}
        <g style={{ ...smooth, transform: `translate(${headShift}px, ${lift}px)` }} opacity={fade('x')} {...handle('x')}>
          <Block x={-28} d={NOZZLE_DEPTH - 6} h={BED_TOP + 26} w={56} deep={24} tall={72} faces={SILVER} />
          <Block x={-18} d={NOZZLE_DEPTH - 6} h={BED_TOP + 13} w={36} deep={18} tall={13} faces={DARK} />
          <circle cx={project(0, NOZZLE_DEPTH - 6, BED_TOP + 68)[0]} cy={project(0, NOZZLE_DEPTH - 6, BED_TOP + 68)[1]} r={16} fill="#17181c" stroke={lit('x')} strokeWidth={3} />
          <circle cx={project(0, NOZZLE_DEPTH - 6, BED_TOP + 68)[0]} cy={project(0, NOZZLE_DEPTH - 6, BED_TOP + 68)[1]} r={9} fill="none" stroke="#e5b80b" strokeWidth={2.5} />
          {/* heatsink fins, heater block and brass nozzle */}
          {[0, 1, 2].map((n) => <rect key={n} x={nozzle[0] - 11} y={nozzle[1] - 27 + n * 4} width={22} height={2.4} rx={1} fill="url(#steel)" />)}
          <rect x={nozzle[0] - 9} y={nozzle[1] - 15} width={18} height={5} rx={1.5} fill="url(#dark)" />
          <path d={`M ${nozzle[0] - 7} ${nozzle[1] - 10} h 14 l -5 10 h -4 z`} fill="url(#brass)" />
          <text x={project(0, NOZZLE_DEPTH - 6, BED_TOP + 36)[0]} y={project(0, NOZZLE_DEPTH - 6, BED_TOP + 36)[1]} textAnchor="middle" fontSize={13} fontWeight={600} fill="#2b2d33" pointerEvents="none">↔ X</text>
        </g>
      </svg>
      <p className="mt-2 text-center text-sm font-semibold tabular-nums" role="status">
        {drag?.distance ? `${drag.axis.toUpperCase()} ${drag.distance > 0 ? '+' : ''}${drag.distance} mm, let go to move` : `X ${read('x')} · Y ${read('y')} · Z ${read('z')}`}
      </p>
      <p className="mt-1 text-center text-xs text-muted">
        {position && known('x') ? '' : 'Press Home to set the position; until then the drawing cannot follow. '}
        The position is worked out from what A1 Studio sends, not measured.
      </p>
    </Card>
  );
}
