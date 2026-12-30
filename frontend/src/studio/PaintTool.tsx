import { Brush, Droplet, Eraser, FlipHorizontal2, Layers, PaintBucket, Redo2, Rotate3d, Undo2, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Card } from '../components/ui';
import { useStore } from '../lib/store';
import { export3mf, load3mf, loadStl, MAX_TRIANGLES, neighbours, repaint3mf, SAMPLES, settle, subdivide, type Source, type Triangles } from './mesh';
import { COLOURS, colourName, rgb } from './palette';
import { createScene } from './scene';
import { Swatches } from './Swatches';

type Tool = 'orbit' | 'brush' | 'fill' | 'pick' | 'erase';
const TOOLS: [Tool, string, LucideIcon][] = [['orbit', 'Rotate', Rotate3d], ['brush', 'Brush', Brush], ['fill', 'Smart fill', PaintBucket], ['pick', 'Pick colour', Droplet], ['erase', 'Eraser', Eraser]];
const DEFAULTS = ['#F8FAFC', '#E63946', '#1D4ED8', '#FFD60A'];
const demo = () => !!(window as { __CAMERA__?: string }).__CAMERA__;

export default function PaintTool() {
  const { live, toast } = useStore();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof createScene>>(null);
  const model = useRef<{ mesh: THREE.Mesh; triangles: Triangles; paint: Uint8Array; near: number[][]; source?: Source }>(null);
  const undo = useRef<Uint8Array[]>([]);
  const redo = useRef<Uint8Array[]>([]);
  const [palette, setPalette] = useState(DEFAULTS);
  const [active, setActive] = useState(1);
  const [tool, setTool] = useState<Tool>('brush');
  const [radius, setRadius] = useState(5);
  const [angle, setAngle] = useState(30);
  const [bands, setBands] = useState(4);
  const [info, setInfo] = useState({ name: '', triangles: 0, used: [] as number[], projectFilaments: 0, fromFile: false });
  const settings = useRef({ tool, active, radius, angle, palette });
  settings.current = { tool, active, radius, angle, palette };

  const recolour = useCallback(() => {
    const m = model.current;
    if (!m) return;
    const colours = settings.current.palette.map((c) => new THREE.Color().setRGB(...(rgb(c).map((v) => v / 255) as [number, number, number]), THREE.SRGBColorSpace));
    const attribute = m.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const array = attribute.array as Float32Array;
    m.paint.forEach((slot, f) => { const c = colours[slot] ?? colours[0]; for (let k = 0; k < 3; k++) array.set([c.r, c.g, c.b], f * 9 + k * 3); });
    attribute.needsUpdate = true;
    view.current?.render();
  }, []);
  const refreshInfo = useCallback((name?: string) => setInfo((old) => ({
    name: name ?? old.name, triangles: model.current?.paint.length ?? 0, used: [...new Set(model.current?.paint)].sort((a, b) => a - b),
    projectFilaments: model.current?.source?.colours.length ?? 0, fromFile: !!model.current?.source,
  })), []);

  const show = useCallback((triangles: Triangles, name: string, paint?: Uint8Array, source?: Source) => {
    const v = view.current!;
    if (model.current) { v.scene.remove(model.current.mesh); model.current.mesh.geometry.dispose(); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(triangles, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(triangles.length), 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide, flatShading: true }));
    v.scene.add(mesh);
    model.current = { mesh, triangles, paint: paint ?? new Uint8Array(triangles.length / 9), near: neighbours(triangles), source };
    undo.current = []; redo.current = [];
    geometry.computeBoundingBox();
    v.frame(geometry.boundingBox!);
    recolour();
    refreshInfo(name);
  }, [recolour, refreshInfo]);

  const remember = () => {
    undo.current.push(model.current!.paint.slice());
    if (undo.current.length > 40) undo.current.shift();
    redo.current = [];
  };
  const step = (from: Uint8Array[], to: Uint8Array[]) => {
    const state = from.pop();
    if (!state || !model.current) return;
    to.push(model.current.paint.slice());
    model.current.paint.set(state);
    recolour(); refreshInfo();
  };

  useEffect(() => {
    const v = createScene(host.current!);
    view.current = v;
    show(SAMPLES.Vase(), 'Vase (practice shape)');
    const ray = new THREE.Raycaster();
    const canvas = v.renderer.domElement;
    let painting = false;
    const hit = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1), v.camera);
      return model.current ? ray.intersectObject(model.current.mesh)[0] : undefined;
    };
    const apply = (e: PointerEvent) => {
      const found = hit(e), m = model.current;
      if (!found || !m) return;
      const { tool: t, active: slot, radius: r, angle: a } = settings.current;
      const start = found.faceIndex!;
      if (t === 'pick') { setActive(m.paint[start]); setTool('brush'); return; }
      const value = t === 'erase' ? 0 : slot;
      const p = m.triangles;
      const normal = (f: number) => new THREE.Triangle(...[0, 3, 6].map((k) => new THREE.Vector3().fromArray(p, f * 9 + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]).getNormal(new THREE.Vector3());
      const within = (f: number) => {
        for (let k = 0; k < 3; k++) if (Math.hypot(p[f * 9 + k * 3] - found.point.x, p[f * 9 + k * 3 + 1] - found.point.y, p[f * 9 + k * 3 + 2] - found.point.z) <= r) return true;
        return false;
      };
      // Spread across touching triangles, so paint never jumps through to another surface.
      const limit = Math.cos((a * Math.PI) / 180);
      const seen = new Set([start]), queue = [start];
      while (queue.length) {
        const f = queue.pop()!;
        m.paint[f] = value;
        // Copies of an object share one mesh in the file, so they are painted together.
        if (m.source) for (let other = m.source.twin[f]; other !== f; other = m.source.twin[other]) m.paint[other] = value;
        const n = t === 'fill' ? normal(f) : null;
        for (const next of m.near[f]) {
          if (seen.has(next)) continue;
          if (t === 'fill' ? n!.dot(normal(next)) >= limit : within(next)) { seen.add(next); queue.push(next); }
        }
      }
      recolour();
    };
    const down = (e: PointerEvent) => {
      // Left button on the model paints; anywhere else turns the view.
      if (e.button !== 0 || settings.current.tool === 'orbit' || !hit(e)) return;
      v.controls.enabled = false;
      if (settings.current.tool !== 'pick') remember();
      painting = settings.current.tool === 'brush' || settings.current.tool === 'erase';
      apply(e);
    };
    const move = (e: PointerEvent) => painting && apply(e);
    const up = () => { painting = false; v.controls.enabled = true; refreshInfo(); };
    canvas.addEventListener('pointerdown', down, true);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointerup', up); v.dispose(); model.current = null; };
  }, [show, recolour, refreshInfo]);

  useEffect(recolour, [palette, recolour]);

  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 80e6) throw new Error('Choose a model under 80 MB');
      const data = await file.arrayBuffer();
      const loaded = /\.3mf$/i.test(file.name) ? load3mf(data) : undefined;
      const triangles = loaded?.triangles ?? loadStl(data);
      if (!triangles.length || triangles.length / 9 > MAX_TRIANGLES) throw new Error(`Models need 1 to ${MAX_TRIANGLES.toLocaleString()} triangles`);
      const paint = loaded?.paint;
      const needed = paint ? paint.reduce((a, b) => Math.max(a, b), 0) + 1 : 0;
      const next = [...palette];
      loaded?.source.colours.forEach((c, i) => { next[i] = c; });
      while (next.length < needed) next.push(COLOURS[(6 + next.length) % COLOURS.length][1]);
      setPalette(next);
      settings.current.palette = next;
      show(settle(triangles), file.name, paint, loaded?.source);
    } catch (error) { toast((error as Error).message, 'error'); }
  };
  const refine = () => {
    const m = model.current!;
    if (m.source) return toast('A finer mesh would rebuild the 3MF and lose its objects and settings. Use it with STL files.', 'warning');
    if (m.paint.length * 4 > MAX_TRIANGLES) return toast('This mesh is already as fine as it can get', 'warning');
    const paint = new Uint8Array(m.paint.length * 4);
    m.paint.forEach((slot, f) => paint.fill(slot, f * 4, f * 4 + 4));
    show(subdivide(m.triangles), info.name, paint);
  };
  const edit = (change: (paint: Uint8Array, m: NonNullable<typeof model.current>) => void) => {
    if (!model.current) return;
    remember(); change(model.current.paint, model.current); recolour(); refreshInfo();
  };
  const byHeight = () => edit((paint, m) => {
    const box = new THREE.Box3().setFromObject(m.mesh), height = box.max.z - box.min.z || 1;
    paint.forEach((_, f) => {
      const z = (m.triangles[f * 9 + 2] + m.triangles[f * 9 + 5] + m.triangles[f * 9 + 8]) / 3;
      paint[f] = Math.min(bands - 1, Math.floor(((z - box.min.z) / height) * bands)) % palette.length;
    });
  });
  const save = (data: Blob, name: string) => {
    if (demo()) return toast('Saving files is switched off in this demo page. It works in the real app.', 'warning');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(data);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const savePainted = () => {
    const m = model.current;
    if (!m) return;
    try {
      save(new Blob([(m.source ? repaint3mf(m.source, m.paint) : export3mf(m.triangles, m.paint)) as BlobPart]), `${stem}_painted.3mf`);
    } catch (error) { toast((error as Error).message, 'error'); }
  };
  const stem = info.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_') || 'model';
  const slots = live.status?.telemetry.trays.filter((t) => t.id !== 254 && t.color) ?? [];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="!p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {TOOLS.map(([id, label, Icon]) => (
            <button key={id} className={tool === id ? 'btn-primary' : 'btn'} aria-pressed={tool === id} onClick={() => setTool(id)}><Icon size={16} aria-hidden />{label}</button>
          ))}
          <span className="ml-auto flex gap-2">
            <button className="btn" aria-label="Undo" onClick={() => step(undo.current, redo.current)}><Undo2 size={16} /></button>
            <button className="btn" aria-label="Redo" onClick={() => step(redo.current, undo.current)}><Redo2 size={16} /></button>
          </span>
        </div>
        <div ref={host} className="h-[62vh] min-h-80 overflow-hidden rounded-xl border border-line" style={{ background: 'radial-gradient(circle at 50% 30%, #1e293b, #0b1120)' }} />
        <p className="mt-2 text-xs text-muted">{info.name} · {info.triangles.toLocaleString()} triangles. Drag on the model to paint; drag empty space to turn it; scroll to zoom.</p>
      </Card>
      <div className="space-y-5">
        <Card title="Palette" actions={slots.length ? <button className="btn" onClick={() => setPalette((p) => [...slots.map((s) => s.color!), ...p.slice(slots.length)])}>Use AMS colours</button> : undefined}>
          <div className="mb-3 flex flex-wrap gap-2">
            {palette.map((c, i) => (
              <button key={i} aria-label={`Filament ${i + 1}: ${colourName(c)}`} aria-pressed={active === i} title={colourName(c)} onClick={() => { setActive(i); if (tool === 'orbit' || tool === 'erase') setTool('brush'); }}
                className={`grid h-11 w-11 cursor-pointer place-items-center rounded-xl border border-black/30 text-sm font-bold ${active === i ? 'ring-2 ring-accent ring-offset-2 ring-offset-panel' : ''}`}
                style={{ background: c, color: rgb(c).reduce((a, b) => a + b) > 380 ? '#000' : '#fff' }}>{i + 1}</button>
            ))}
            {palette.length < 16 && <button className="h-11 w-11 cursor-pointer rounded-xl border-2 border-dashed border-line text-xl text-muted" aria-label="Add colour" onClick={() => { setPalette([...palette, '#7C3AED']); setActive(palette.length); }}>+</button>}
          </div>
          <Swatches value={palette[active] ?? palette[0]} onChange={(hex) => setPalette(palette.map((c, i) => (i === active ? hex : c)))} />
          {palette.length > 4 && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">The A1 with AMS lite prints 4 colours. More than 4 cannot be printed in one go.</p>}
        </Card>
        <Card title="Brush and fill">
          <label className="block text-sm">Brush size <b>{radius} mm</b>
            <input type="range" className="slider" min={1} max={30} value={radius} style={{ ['--fill' as string]: `${((radius - 1) / 29) * 100}%` }} onChange={(e) => setRadius(Number(e.target.value))} /></label>
          <label className="block text-sm">Smart fill edge angle <b>{angle}°</b>
            <input type="range" className="slider" min={1} max={90} value={angle} style={{ ['--fill' as string]: `${((angle - 1) / 89) * 100}%` }} onChange={(e) => setAngle(Number(e.target.value))} /></label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn" onClick={refine} title="Smaller triangles give finer edges"><FlipHorizontal2 size={16} aria-hidden />Finer mesh</button>
            <button className="btn" onClick={() => edit((p) => p.fill(active))}><PaintBucket size={16} aria-hidden />Paint all</button>
            <button className="btn" onClick={() => edit((p) => p.fill(0))}><Eraser size={16} aria-hidden />Clear</button>
          </div>
          <div className="mt-3 flex items-center gap-2 text-sm">
            <button className="btn" onClick={byHeight}><Layers size={16} aria-hidden />Stripes by height</button>
            <input className="field w-16 text-right" inputMode="numeric" aria-label="Number of stripes" value={bands} onChange={(e) => setBands(Math.min(40, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))} /> bands
          </div>
        </Card>
        <Card title="Open and save">
          <div className="flex flex-wrap gap-2">
            <label className="btn-primary">Open STL or 3MF<input type="file" accept=".stl,.3mf" className="sr-only" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} /></label>
            {Object.keys(SAMPLES).map((n) => <button key={n} className="btn" onClick={() => show(SAMPLES[n](), `${n} (practice shape)`)}>{n}</button>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={savePainted}>Save painted 3MF</button>
            <button className="btn" onClick={() => view.current?.renderer.domElement.toBlob((b) => b && save(b, `${stem}.png`))}>Save picture</button>
          </div>
          <div className="mt-3 text-xs text-muted">
            {info.fromFile ? 'Saving keeps your file’s objects, plates and settings and changes only the paint. ' : ''}
            To print it: open the saved 3MF in Bambu Studio, set these filament colours, slice, export the plate and upload it here.
            {info.projectFilaments > 0 && info.used.some((s) => s >= info.projectFilaments) && (
              <p className="mt-1 text-amber-600 dark:text-amber-400">This project lists {info.projectFilaments} filament(s). Add the extra filaments in Bambu Studio before slicing.</p>
            )}
            <ul className="mt-1 space-y-0.5">{info.used.map((s) => <li key={s} className="flex items-center gap-2"><i className="h-3 w-3 rounded-full border border-line" style={{ background: palette[s] }} />Filament {s + 1}: {colourName(palette[s] ?? '#000000')}</li>)}</ul>
          </div>
        </Card>
      </div>
    </div>
  );
}
