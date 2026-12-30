import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Card, Empty, useCan } from '../components/ui';
import { api } from '../lib/api';
import { duration } from '../lib/format';
import { useStore } from '../lib/store';
import type { LibraryFile } from '../lib/types';
import { useData } from '../lib/useData';
import { matchSlots } from './match';
import { createScene } from './scene';
import { Swatches } from './Swatches';

interface Path { tools: Record<string, number[]>; layers: number; layer_step: number; segments: number }

export default function PrintPreview() {
  const { live, act, toast } = useStore();
  const can = useCan();
  const files = useData<{ files: LibraryFile[] }>('/files');
  const [choice, setChoice] = useState('');
  const [path, setPath] = useState<Path | null>(null);
  // Only what the user picked is stored, so slot changes on the printer show at once.
  const wanted = useRef('');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [height, setHeight] = useState(100);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof createScene>>(null);
  const lines = useRef<Map<number, THREE.LineSegments>>(new Map());

  const options = files.data?.files.flatMap((f) => f.meta.plates.map((p) => ({ key: `${f.id}:${p.index}`, file: f, plate: p }))) ?? [];
  const current = options.find((o) => o.key === choice) ?? options[0];
  const trays = live.status?.telemetry.trays ?? [];
  const slots = trays.filter((t) => t.id !== 254);
  const filaments = current?.plate.filaments ?? [];
  const mapping: Record<number, number> = { ...matchSlots(filaments, slots), ...chosen };
  // The preview starts with the colours that would actually print.
  const colours: Record<number, string> = Object.fromEntries(filaments.map((f) => [f.id, picked[f.id] ?? trays.find((s) => s.id === mapping[f.id])?.color ?? f.color ?? '#2BA84A']));
  const colourKey = JSON.stringify(colours);

  useEffect(() => {
    view.current = createScene(host.current!);
    return () => view.current?.dispose();
  }, []);

  const key = current?.key;
  // Another plate starts from a clean slate.
  const [shown, setShown] = useState(key);
  if (shown !== key) { setShown(key); setPath(null); setEditing(null); setHeight(100); setPicked({}); setChosen({}); }
  useEffect(() => {
    if (!current) return;
    wanted.current = current.key;
    api<Path>('GET', `/files/${current.file.id}/plates/${current.plate.index}/toolpath`)
      .then((found) => { if (wanted.current === current.key) setPath(found); })
      .catch((e) => toast(e.message, 'error'));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = view.current!;
    lines.current.forEach((l) => { v.scene.remove(l); l.geometry.dispose(); });
    lines.current.clear();
    const box = new THREE.Box3();
    for (const [tool, points] of Object.entries(path?.tools ?? {})) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox!);
      const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial());
      lines.current.set(Number(tool) + 1, line);
      v.scene.add(line);
    }
    if (!box.isEmpty()) v.frame(box);
    v.render();
  }, [path]);

  useEffect(() => {
    const only = filaments[0]?.id;
    lines.current.forEach((line, id) => (line.material as THREE.LineBasicMaterial).color.set(colours[id] ?? colours[only] ?? '#2BA84A'));
    const top = current?.plate.max_z ?? 256;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), (top * height) / 100 + 0.01);
    view.current!.renderer.clippingPlanes = height < 100 ? [plane] : [];
    view.current!.render();
  }, [colourKey, path, height]); // eslint-disable-line react-hooks/exhaustive-deps

  const choices = filaments.length === 1 ? trays : slots;
  const useAms = slots.length > 0 && !(filaments.length === 1 && mapping[filaments[0].id] === 254);
  const highest = Math.max(1, ...filaments.map((f) => f.id));
  const printOptions = {
    bed_levelling: true, use_ams: useAms,
    ams_mapping: useAms ? Array.from({ length: highest }, (_, i) => mapping[i + 1] ?? -1) : [],
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <Card className="!p-3 min-w-0">
        <select className="field mb-3 w-full" aria-label="File to preview" value={current?.key ?? ''} onChange={(e) => setChoice(e.target.value)}>
          {options.map((o) => <option key={o.key} value={o.key}>{o.file.name} · plate {o.plate.index}</option>)}
        </select>
        <div ref={host} className="h-[52vh] min-h-72 overflow-hidden rounded-lg lg:h-[calc(100dvh-24rem)] lg:min-h-[22rem]" style={{ background: 'radial-gradient(circle at 50% 30%, #23232c, #0c0c10)' }} />
        {!options.length && <Empty>Upload a sliced file first; its toolpaths will show here.</Empty>}
        {current && (
          <>
            <label className="mt-2 block text-sm">Show up to <b>{height}%</b> of the height
              <input type="range" className="slider" min={1} max={100} value={height} style={{ ['--fill' as string]: `${height}%` }} onChange={(e) => setHeight(Number(e.target.value))} /></label>
            <p className="text-xs text-muted">{path ? `${path.segments.toLocaleString()} paths${path.layer_step > 1 ? `, every ${path.layer_step}th layer shown` : ''}` : 'Reading toolpaths…'} · {duration(current.plate.print_seconds)}</p>
          </>
        )}
      </Card>
      <Card title="Colours for this print">
        {filaments.map((f) => (
          <div key={f.id} className="tile mb-3 text-sm">
            <div className="flex items-center gap-3">
              <button className="h-10 w-10 shrink-0 cursor-pointer rounded-xl border border-black/30" style={{ background: colours[f.id] }} aria-label={`Change preview colour of filament ${f.id}`} onClick={() => setEditing(editing === f.id ? null : f.id)} />
              <div className="min-w-0 flex-1"><div className="font-semibold">Filament {f.id}</div><div className="text-xs text-muted">{f.material ?? 'unknown'} · click the colour to change the preview</div></div>
            </div>
            {editing === f.id && <div className="mt-3"><Swatches value={colours[f.id]} onChange={(hex) => setPicked({ ...picked, [f.id]: hex })} /></div>}
            {slots.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">Print with</span>
                {choices.map((s) => (
                  <button key={s.id} title={`${s.label}: ${s.material ?? 'empty'}`} aria-label={`Filament ${f.id} from ${s.label}`} aria-pressed={mapping[f.id] === s.id}
                    className={`h-8 w-8 cursor-pointer rounded-full border-2 border-black/30 ${mapping[f.id] === s.id ? 'ring-2 ring-accent ring-offset-2 ring-offset-panel' : ''}`}
                    style={{ background: s.color ?? 'transparent' }}
                    onClick={() => { setChosen({ ...chosen, [f.id]: s.id }); setPicked(Object.fromEntries(Object.entries(picked).filter(([id]) => Number(id) !== f.id))); }} />
                ))}
              </div>
            )}
          </div>
        ))}
        {current && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!can('print_start') || live.status?.telemetry.busy}
              onClick={() => act('/print/start', { file_id: current.file.id, plate: current.plate.index, options: printOptions, plate_confirmed: false, accept_warnings: false }, { confirmKey: 'print', success: 'Print sent to printer' })}>Print with these slots</button>
            <button className="btn" onClick={() => act('/queue', { file_id: current.file.id, plate: current.plate.index, copies: 1, options: printOptions }, { success: 'Added to queue' })}>Add to queue</button>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">The file is not changed. The printed colour is whatever is on the slot you pick; the preview colour is only for looking. To give different areas different colours, paint the model and re-slice it.</p>
      </Card>
    </div>
  );
}
