import { Box, Brush, Droplet, Eraser, Eye, EyeOff, FolderOpen, Grid3x3, Layers, Maximize, PaintBucket, Redo2, Rotate3d, Save, Trash2, Undo2, Download, Camera, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Card } from '../components/ui';
import { when } from '../lib/format';
import { useStore } from '../lib/store';
import { export3mf, load3mf, loadStl, MAX_TRIANGLES, neighbours, repaint3mf, SAMPLES, settle, subdivide, UNTOUCHED, type Part, type Source, type Triangles } from './mesh';
import { COLOURS, colourName, rgb } from './palette';
import { deleteProject, listProjects, saveProject, type Project } from './projects';
import { createScene } from './scene';
import { Swatches } from './Swatches';

type Tool = 'orbit' | 'brush' | 'fill' | 'pick' | 'erase';
const TOOLS: [Tool, string, LucideIcon, string][] = [['orbit', 'Rotate', Rotate3d, 'R'], ['brush', 'Brush', Brush, 'B'], ['fill', 'Smart fill', PaintBucket, 'F'], ['pick', 'Pick colour', Droplet, 'I'], ['erase', 'Eraser', Eraser, 'E']];
const DEFAULTS = ['#F8FAFC', '#E63946', '#1D4ED8', '#FFD60A'];
const shownSlot = (m: { source?: Source }, f: number, value: number) => (value === UNTOUCHED ? m.source!.under[f] : value);
const VIEWS: [string, [number, number, number] | null][] = [['Fit', null], ['Top', [0, -0.001, 1]], ['Front', [0, -1, 0]], ['Side', [1, 0, 0]], ['3D', [0.8, -1.2, 0.8]]];
const demo = () => !!(window as { demoCameraImage?: string }).demoCameraImage;

interface Model {
  mesh: THREE.Mesh; triangles: Triangles; paint: Uint8Array; near: number[][]; parts: Part[];
  hidden: Set<number>; source?: Source; file?: ArrayBuffer; project: string;
}

export default function PaintTool() {
  const { live, toast, confirm } = useStore();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof createScene>>(null);
  const cursor = useRef<THREE.Mesh>(null);
  const model = useRef<Model>(null);
  const undo = useRef<Uint8Array[]>([]);
  const redo = useRef<Uint8Array[]>([]);
  const [palette, setPalette] = useState(DEFAULTS);
  const [active, setActive] = useState(1);
  const [tool, setTool] = useState<Tool>('brush');
  const [radius, setRadius] = useState(5);
  const [angle, setAngle] = useState(30);
  const [bands, setBands] = useState(4);
  const [info, setInfo] = useState({ name: '', triangles: 0, used: [] as number[], projectFilaments: 0, fromFile: false, parts: [] as (Part & { hidden: boolean })[], undo: 0, redo: 0 });
  const [projects, setProjects] = useState<Project[]>([]);
  const settings = useRef({ tool, active, radius, angle, palette });

  const recolour = useCallback(() => {
    const m = model.current;
    if (!m) return;
    const colours = settings.current.palette.map((c) => new THREE.Color().setRGB(...(rgb(c).map((v) => v / 255) as [number, number, number]), THREE.SRGBColorSpace));
    const attribute = m.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const array = attribute.array as Float32Array;
    m.paint.forEach((value, f) => { const c = colours[shownSlot(m, f, value)] ?? colours[0]; for (let k = 0; k < 3; k++) array.set([c.r, c.g, c.b], f * 9 + k * 3); });
    attribute.needsUpdate = true;
    view.current?.render();
  }, []);

  const refresh = useCallback((name?: string) => {
    const m = model.current;
    setInfo((old) => ({
      name: name ?? old.name, triangles: m?.paint.length ?? 0, used: [...new Set(m ? Array.from(m.paint, (v, f) => shownSlot(m, f, v)) : [])].sort((a, b) => a - b),
      projectFilaments: m?.source?.colours.length ?? 0, fromFile: !!m?.source,
      parts: (m?.parts ?? []).map((p, i) => ({ ...p, hidden: m!.hidden.has(i) })), undo: undo.current.length, redo: redo.current.length,
    }));
  }, []);

  /** Hidden objects are collapsed to nothing, so they are neither drawn nor hit. */
  const applyVisibility = () => {
    const m = model.current!;
    const position = m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    (position.array as Float32Array).set(m.triangles);
    for (const i of m.hidden) (position.array as Float32Array).fill(0, m.parts[i].start * 9, (m.parts[i].start + m.parts[i].count) * 9);
    position.needsUpdate = true;
    m.mesh.geometry.computeBoundingSphere();
    m.mesh.geometry.computeBoundingBox();
    view.current!.render();
  };

  const show = useCallback((triangles: Triangles, name: string, extra: Partial<Pick<Model, 'paint' | 'source' | 'parts' | 'file' | 'project'>> = {}) => {
    const v = view.current!;
    if (model.current) { v.scene.remove(model.current.mesh); model.current.mesh.geometry.dispose(); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(triangles.slice(), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(triangles.length), 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide, flatShading: true }));
    v.scene.add(mesh);
    model.current = {
      mesh, triangles, near: neighbours(triangles), hidden: new Set(), source: extra.source, file: extra.file,
      paint: extra.paint ?? new Uint8Array(triangles.length / 9), parts: extra.parts ?? [{ name, start: 0, count: triangles.length / 9 }],
      project: extra.project ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    };
    undo.current = []; redo.current = [];
    geometry.computeBoundingBox();
    v.frame(geometry.boundingBox!);
    recolour();
    refresh(name);
  }, [recolour, refresh]);

  const remember = () => {
    undo.current.push(model.current!.paint.slice());
    if (undo.current.length > 40) undo.current.shift();
    redo.current = [];
  };
  const step = useCallback((from: Uint8Array[], to: Uint8Array[]) => {
    const state = from.pop();
    if (!state || !model.current) return;
    to.push(model.current.paint.slice());
    model.current.paint.set(state);
    recolour(); refresh();
  }, [recolour, refresh]);

  useEffect(() => {
    const v = createScene(host.current!);
    view.current = v;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.85 }));
    ring.visible = false;
    ring.renderOrder = 10;
    v.scene.add(ring);
    cursor.current = ring;
    show(SAMPLES.Vase(), 'Vase (practice shape)');
    const ray = new THREE.Raycaster();
    const canvas = v.renderer.domElement;
    let painting = false;
    const hit = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1), v.camera);
      return model.current ? ray.intersectObject(model.current.mesh)[0] : undefined;
    };
    const apply = (found: THREE.Intersection) => {
      const m = model.current!;
      const { tool: t, active: slot, radius: r, angle: a } = settings.current;
      const start = found.faceIndex!;
      if (t === 'pick') { setActive(shownSlot(m, start, m.paint[start])); setTool('brush'); return; }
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
    const point = (found: THREE.Intersection | undefined) => {
      const { tool: t, radius: r } = settings.current;
      ring.visible = !!found && (t === 'brush' || t === 'erase');
      if (ring.visible) {
        ring.position.copy(found!.point);
        ring.scale.setScalar(r);
        ring.lookAt(found!.point.clone().add(found!.face!.normal));
      }
      v.render();
    };
    const down = (e: PointerEvent) => {
      // Left button on the model paints; anywhere else turns the view.
      if (e.button !== 0 || settings.current.tool === 'orbit') return;
      const found = hit(e);
      if (!found) return;
      v.controls.enabled = false;
      if (settings.current.tool !== 'pick') remember();
      painting = settings.current.tool === 'brush' || settings.current.tool === 'erase';
      apply(found);
    };
    const move = (e: PointerEvent) => {
      const found = hit(e);
      if (painting && found) apply(found);
      point(found);
    };
    const up = () => { painting = false; v.controls.enabled = true; refresh(); };
    const leave = () => { ring.visible = false; v.render(); };
    canvas.addEventListener('pointerdown', down, true);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    window.addEventListener('pointerup', up);
    listProjects().then(setProjects).catch(() => {});
    return () => { window.removeEventListener('pointerup', up); v.dispose(); model.current = null; };
  }, [show, recolour, refresh]);

  useEffect(() => { settings.current = { tool, active, radius, angle, palette }; }, [tool, active, radius, angle, palette]);
  useEffect(() => { settings.current.palette = palette; recolour(); }, [palette, recolour]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea, [role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); if (e.shiftKey) step(redo.current, undo.current); else step(undo.current, redo.current); return; }
      if ((e.ctrlKey || e.metaKey) && key === 'y') { e.preventDefault(); step(redo.current, undo.current); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const found = TOOLS.find((t) => t[3].toLowerCase() === key);
      if (found) setTool(found[0]);
      else if (key === '[') setRadius((r) => Math.max(1, r - 1));
      else if (key === ']') setRadius((r) => Math.min(30, r + 1));
      else if (/^[1-9]$/.test(key) && Number(key) <= settings.current.palette.length) setActive(Number(key) - 1);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [step]);

  /** The palette with a project's colours in front, long enough for every filament used. */
  const paletteFor = (colours: string[], paint: Uint8Array | undefined) => {
    const next = [...palette];
    colours.forEach((c, i) => { next[i] = c; });
    const needed = paint ? paint.reduce((a, b) => (b === UNTOUCHED ? a : Math.max(a, b)), 0) + 1 : 0;
    while (next.length < needed) next.push(COLOURS[(6 + next.length) % COLOURS.length][1]);
    return next;
  };

  const openData = (data: ArrayBuffer, name: string, is3mf: boolean, saved?: Project) => {
    const loaded = is3mf ? load3mf(data) : undefined;
    const triangles = loaded?.triangles ?? loadStl(data);
    if (!triangles.length || triangles.length / 9 > MAX_TRIANGLES) throw new Error(`Models need 1 to ${MAX_TRIANGLES.toLocaleString()} triangles`);
    if (saved && saved.paint.length !== triangles.length / 9) throw new Error('This project no longer matches its model');
    const paint = saved ? saved.paint.slice() : loaded?.paint;
    const next = saved ? saved.palette : paletteFor(loaded?.source.colours ?? [], paint);
    setPalette(next);
    settings.current.palette = next;
    show(settle(triangles), name, { paint, source: loaded?.source, parts: loaded?.parts, file: is3mf ? data : undefined, project: saved?.id });
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 80e6) throw new Error('Choose a model under 80 MB');
      openData(await file.arrayBuffer(), file.name, /\.3mf$/i.test(file.name));
    } catch (error) { toast((error as Error).message, 'error'); }
  };
  const keep = async () => {
    const m = model.current!;
    try {
      await saveProject({ id: m.project, name: info.name, updated: Date.now(), palette, paint: m.paint.slice(), ...(m.file ? { file: m.file } : { triangles: m.triangles }) });
      setProjects(await listProjects());
      toast('Project saved in this browser', 'success');
    } catch (error) { toast((error as Error).message, 'error'); }
  };
  const reopen = (project: Project) => {
    try {
      if (project.file) openData(project.file, project.name, true, project);
      else {
        setPalette(project.palette); settings.current.palette = project.palette;
        show(project.triangles!.slice(), project.name, { paint: project.paint.slice(), project: project.id });
      }
    } catch (error) { toast((error as Error).message, 'error'); }
  };

  const refine = () => {
    const m = model.current!;
    if (m.source) return toast('A finer mesh would rebuild the 3MF and lose its objects and settings. Use it with STL files.', 'warning');
    if (m.paint.length * 4 > MAX_TRIANGLES) return toast('This mesh is already as fine as it can get', 'warning');
    const paint = new Uint8Array(m.paint.length * 4);
    m.paint.forEach((slot, f) => paint.fill(slot, f * 4, f * 4 + 4));
    show(subdivide(m.triangles), info.name, { paint, project: m.project });
  };
  const edit = (change: (paint: Uint8Array, m: Model) => void) => {
    const m = model.current;
    if (!m) return;
    remember(); change(m.paint, m); recolour(); refresh();
  };
  const paintPart = (part: Part) => edit((paint, m) => {
    for (let f = part.start; f < part.start + part.count; f++) {
      paint[f] = active;
      if (m.source) for (let other = m.source.twin[f]; other !== f; other = m.source.twin[other]) paint[other] = active;
    }
  });
  const toggle = (index: number) => {
    const m = model.current!;
    if (!m.hidden.delete(index)) m.hidden.add(index);
    applyVisibility(); refresh();
  };
  const byHeight = () => edit((paint, m) => {
    const box = new THREE.Box3().setFromArray(m.triangles), height = box.max.z - box.min.z || 1;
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
  const stem = info.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_') || 'model';
  const savePainted = () => {
    const m = model.current;
    if (!m) return;
    try {
      save(new Blob([(m.source ? repaint3mf(m.source, m.paint) : export3mf(m.triangles, m.paint)) as BlobPart]), `${stem}_painted.3mf`);
    } catch (error) { toast((error as Error).message, 'error'); }
  };
  const fit = () => {
    const box = model.current?.mesh.geometry.boundingBox;
    if (box) view.current!.frame(box);
  };
  const slots = live.status?.telemetry.trays.filter((t) => t.id !== 254 && t.color) ?? [];
  const slider = (label: string, amount: number, min: number, max: number, unit: string, set: (v: number) => void, hint: string) => (
    <label className="block text-[13px]" title={hint}>
      <span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-muted">{amount}{unit}</span></span>
      <input type="range" className="slider" min={min} max={max} value={amount} aria-label={label} style={{ ['--fill' as string]: `${((amount - min) / (max - min)) * 100}%` }} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-1 border-b border-line p-1.5">
          {TOOLS.map(([id, label, Icon, key]) => (
            <button key={id} className={tool === id ? 'btn-primary' : 'btn-ghost'} aria-pressed={tool === id} title={`${label} (${key})`} onClick={() => setTool(id)}>
              <Icon size={15} aria-hidden /><span className="hidden sm:inline">{label}</span><span className="sr-only sm:hidden">{label}</span>
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" />
          <button className="btn-ghost btn-icon" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!info.undo} onClick={() => step(undo.current, redo.current)}><Undo2 size={15} /></button>
          <button className="btn-ghost btn-icon" aria-label="Redo" title="Redo (Ctrl Y)" disabled={!info.redo} onClick={() => step(redo.current, undo.current)}><Redo2 size={15} /></button>
          <span className="ml-auto truncate px-2 text-xs text-muted">{info.name}</span>
        </div>
        <div className="relative">
          <div ref={host} className="h-[52vh] min-h-72 lg:h-[calc(100dvh-19rem)] lg:min-h-[26rem]" style={{ background: 'radial-gradient(circle at 50% 30%, #23232c, #0c0c10)' }} />
          <div className="absolute right-2 top-2 flex flex-col gap-1 rounded-lg bg-black/55 p-1 text-zinc-200">
            {VIEWS.map(([label, direction]) => (
              <button key={label} className="h-7 w-11 cursor-pointer rounded text-[11px] font-medium hover:bg-white/15" aria-label={`${label} view`}
                onClick={() => (direction ? view.current?.look(direction) : fit())}>{direction ? label : <Maximize size={13} className="mx-auto" />}</button>
            ))}
          </div>
          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/55 px-2 py-1 text-[11px] text-zinc-300">
            {info.triangles.toLocaleString()} triangles. Drag on the model to paint; drag empty space to turn; scroll to zoom.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
          {palette.map((c, i) => (
            <button key={i} aria-label={`Filament ${i + 1}: ${colourName(c)}`} aria-pressed={active === i} title={`${colourName(c)} (${i + 1})`}
              onClick={() => { setActive(i); if (tool === 'orbit' || tool === 'erase') setTool('brush'); }}
              className={`grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-black/30 text-xs font-bold ${active === i ? 'ring-2 ring-accent ring-offset-2 ring-offset-panel' : ''}`}
              style={{ background: c, color: rgb(c).reduce((a, b) => a + b) > 380 ? '#000' : '#fff' }}>{i + 1}</button>
          ))}
          {palette.length < 16 && <button className="h-8 w-8 cursor-pointer rounded-lg border border-dashed border-line-strong text-muted hover:text-ink" aria-label="Add colour" onClick={() => { setPalette([...palette, '#7C3AED']); setActive(palette.length); }}>+</button>}
          {slots.length > 0 && <button className="btn-ghost ml-auto" onClick={() => setPalette((p) => [...slots.map((s) => s.color!), ...p.slice(slots.length)])}>Use AMS colours</button>}
        </div>
      </div>

      <div className="relative space-y-3 lg:max-h-[calc(100dvh-12.5rem)] lg:overflow-y-auto">
        <Card title={`Filament ${active + 1} · ${colourName(palette[active] ?? palette[0])}`}>
          <Swatches value={palette[active] ?? palette[0]} onChange={(hex) => setPalette(palette.map((c, i) => (i === active ? hex : c)))} />
          {palette.length > 4 && <p className="mt-2 text-xs text-warning">The A1 with AMS lite prints 4 colours. More than 4 cannot be printed in one go.</p>}
        </Card>
        <Card title="Brush and fill" icon={Brush}>
          {slider('Brush size', radius, 1, 30, ' mm', setRadius, 'Keys [ and ]')}
          {slider('Smart fill edge angle', angle, 1, 90, '°', setAngle, 'Fill stops at edges sharper than this')}
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button className="btn" onClick={() => edit((p) => p.fill(active))}><PaintBucket size={14} aria-hidden />Paint all</button>
            <button className="btn" onClick={() => edit((p) => p.fill(0))}><Eraser size={14} aria-hidden />Clear</button>
            <button className="btn" onClick={refine} title="Smaller triangles give finer edges (STL only)"><Grid3x3 size={14} aria-hidden />Finer mesh</button>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[13px]">
            <button className="btn" onClick={byHeight}><Layers size={14} aria-hidden />Stripes by height</button>
            <input className="field w-14 text-right" inputMode="numeric" aria-label="Number of stripes" value={bands} onChange={(e) => setBands(Math.min(40, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))} /> bands
          </div>
        </Card>
        <Card title="Objects" icon={Box} description={info.parts.length > 1 ? 'Hide others to reach inner faces' : undefined}>
          <ul className="divide-rows max-h-44 overflow-y-auto text-[13px]">
            {info.parts.map((part, i) => (
              <li key={i} className="flex items-center gap-1 py-1">
                <span className={`min-w-0 flex-1 truncate ${part.hidden ? 'text-muted line-through' : ''}`} title={part.name}>{part.name}</span>
                <button className="btn-ghost btn-icon !h-7 !w-7" aria-label={`Paint ${part.name}`} title="Paint whole object" onClick={() => paintPart(part)}><PaintBucket size={13} /></button>
                <button className="btn-ghost btn-icon !h-7 !w-7" aria-label={`${part.hidden ? 'Show' : 'Hide'} ${part.name}`} aria-pressed={part.hidden} onClick={() => toggle(i)}>{part.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Model" icon={FolderOpen}>
          <label className="btn-primary w-full"><FolderOpen size={14} aria-hidden />Open STL or 3MF<input type="file" accept=".stl,.3mf" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">Practice:
            {Object.keys(SAMPLES).map((n) => <button key={n} className="chip" onClick={() => show(SAMPLES[n](), `${n} (practice shape)`)}>{n}</button>)}
          </div>
        </Card>
        <Card title="Projects" icon={Save} actions={<button className="btn" onClick={keep}><Save size={14} aria-hidden />Save project</button>}>
          {projects.length ? (
            <ul className="divide-rows max-h-40 overflow-y-auto">
              {projects.map((p) => (
                <li key={p.id} className="flex items-center gap-1 py-1">
                  <button className="min-w-0 flex-1 cursor-pointer text-left hover:text-accent" onClick={() => reopen(p)} aria-label={`Open project ${p.name}`}>
                    <span className="block truncate text-[13px]">{p.name}</span><span className="block text-[11px] text-muted">{when(p.updated / 1000)}</span>
                  </button>
                  <button className="btn-ghost btn-icon !h-7 !w-7" aria-label={`Delete project ${p.name}`} onClick={async () => { if (await confirm(`Delete the project “${p.name}” from this browser?`)) { await deleteProject(p.id); setProjects(await listProjects()); } }}><Trash2 size={13} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted">Saved projects stay in this browser, so you can carry on painting later.</p>}
        </Card>
        <Card title="Export" icon={Download}>
          <button className="btn-primary w-full" onClick={savePainted}><Download size={14} aria-hidden />Save painted 3MF</button>
          <button className="btn mt-1.5 w-full" onClick={() => view.current?.renderer.domElement.toBlob((b) => b && save(b, `${stem}.png`))}><Camera size={14} aria-hidden />Save picture</button>
          <ul className="mt-3 space-y-1 text-[13px]">
            {info.used.map((s) => <li key={s} className="flex items-center gap-2"><i className="h-3 w-3 rounded-full border border-line-strong" style={{ background: palette[s] }} /><span className="min-w-0 flex-1">Filament {s + 1}: {colourName(palette[s] ?? '#000000')}</span>
              {s !== active && <button className="btn-ghost !h-6 !px-2 !text-xs" title={`Repaint everything in filament ${s + 1} with filament ${active + 1}`}
                onClick={() => edit((p) => p.forEach((value, i) => { if (value === s) p[i] = active; }))}>→ {active + 1}</button>}</li>)}
          </ul>
          <p className="mt-2 text-xs text-muted">
            {info.fromFile ? 'Saving keeps your file’s objects, plates and settings and changes only the paint. ' : ''}
            To print it: open the saved 3MF in Bambu Studio, set these filament colours, slice, export the plate and upload it here.
          </p>
          {info.projectFilaments > 0 && info.used.some((s) => s >= info.projectFilaments) && (
            <p className="mt-1 text-xs text-warning">This project lists {info.projectFilaments} filament(s). Add the extra filaments in Bambu Studio before slicing.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
