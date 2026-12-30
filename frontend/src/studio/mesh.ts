import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

/** Flat triangle soup: 9 numbers per triangle. */
export type Triangles = Float32Array;

export const MAX_TRIANGLES = 400_000;
// Bambu Studio's encoding of "whole triangle painted with filament N" (Model.cpp, CONST_FILAMENTS).
export const PAINT_CODES = ['4', '8', '0C', '1C', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', 'AC', 'BC', 'CC', 'DC'];

/** Put the model in the middle of the plate, resting on it. */
export function settle(t: Triangles): Triangles {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i++) { min[i % 3] = Math.min(min[i % 3], t[i]); max[i % 3] = Math.max(max[i % 3], t[i]); }
  const shift = [128 - (min[0] + max[0]) / 2, 128 - (min[1] + max[1]) / 2, -min[2]];
  return t.map((v, i) => v + shift[i % 3]);
}

export function subdivide(t: Triangles): Triangles {
  const out = new Float32Array(t.length * 4);
  let o = 0;
  const put = (...points: number[][]) => points.forEach((p) => { out.set(p, o); o += 3; });
  for (let i = 0; i < t.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => [t[i + k], t[i + k + 1], t[i + k + 2]]);
    const mid = (p: number[], q: number[]) => p.map((v, k) => (v + q[k]) / 2);
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    put(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return out;
}

/** For each triangle, the triangles that share an edge with it. */
export function neighbours(t: Triangles): number[][] {
  const ids = new Map<string, number>();
  const corner = (i: number) => {
    const key = `${t[i].toFixed(3)},${t[i + 1].toFixed(3)},${t[i + 2].toFixed(3)}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  const edges = new Map<string, number[]>();
  const count = t.length / 9;
  const list: number[][] = Array.from({ length: count }, () => []);
  for (let f = 0; f < count; f++) {
    const v = [corner(f * 9), corner(f * 9 + 3), corner(f * 9 + 6)];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const faces = edges.get(key);
      if (!faces) edges.set(key, [f]);
      else { for (const other of faces) { list[f].push(other); list[other].push(f); } faces.push(f); }
    }
  }
  return list;
}

export function loadStl(buffer: ArrayBuffer): Triangles {
  const geometry = new STLLoader().parse(buffer).toNonIndexed();
  return new Float32Array(geometry.getAttribute('position').array);
}

interface Obj { vertices: number[]; triangles: number[]; paint: number[]; components: { key: string; matrix: THREE.Matrix4 }[] }

const matrixOf = (text: string | null) => {
  const m = new THREE.Matrix4();
  if (!text) return m;
  const v = text.trim().split(/\s+/).map(Number);
  // 3MF stores a 4x3 row-major matrix for row vectors.
  return m.set(v[0], v[3], v[6], v[9], v[1], v[4], v[7], v[10], v[2], v[5], v[8], v[11], 0, 0, 0, 1);
};

export function load3mf(buffer: ArrayBuffer): { triangles: Triangles; paint: Uint8Array } {
  let total = 0;
  const files = unzipSync(new Uint8Array(buffer), {
    filter: (f) => { const wanted = f.name.endsWith('.model'); if (wanted) total += f.originalSize; if (total > 300e6) throw new Error('Model is too large'); return wanted; },
  });
  const objects = new Map<string, Obj>();
  const items: { key: string; matrix: THREE.Matrix4 }[] = [];
  const clean = (p: string) => p.replace(/^\//, '');
  const main = Object.keys(files).find((n) => /(^|\/)3dmodel\.model$/i.test(n));
  if (!main) throw new Error('No model inside this 3MF');
  for (const [name, data] of Object.entries(files)) {
    const xml = new DOMParser().parseFromString(strFromU8(data), 'application/xml');
    const tags = (node: Element | Document, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));
    const ref = (el: Element) => `${clean(el.getAttribute('p:path') ?? name)}#${el.getAttribute('objectid')}`;
    for (const object of tags(xml, 'object')) {
      const entry: Obj = { vertices: [], triangles: [], paint: [], components: [] };
      for (const v of tags(object, 'vertex')) entry.vertices.push(Number(v.getAttribute('x')), Number(v.getAttribute('y')), Number(v.getAttribute('z')));
      for (const tri of tags(object, 'triangle')) {
        entry.triangles.push(Number(tri.getAttribute('v1')), Number(tri.getAttribute('v2')), Number(tri.getAttribute('v3')));
        // Whole-triangle paint only; Bambu Studio's partly painted triangles load as filament 1.
        entry.paint.push(Math.max(0, PAINT_CODES.indexOf(tri.getAttribute('paint_color') ?? '')));
      }
      for (const c of tags(object, 'component')) entry.components.push({ key: ref(c), matrix: matrixOf(c.getAttribute('transform')) });
      objects.set(`${name}#${object.getAttribute('id')}`, entry);
    }
    if (name === main) for (const item of tags(xml, 'item')) items.push({ key: ref(item), matrix: matrixOf(item.getAttribute('transform')) });
  }
  const out: number[] = [];
  const paint: number[] = [];
  const point = new THREE.Vector3();
  const emit = (key: string, matrix: THREE.Matrix4, depth: number) => {
    const object = objects.get(key);
    if (!object || depth > 8) return;
    for (const index of object.triangles) {
      point.fromArray(object.vertices, index * 3).applyMatrix4(matrix);
      out.push(point.x, point.y, point.z);
      if (out.length > MAX_TRIANGLES * 9) throw new Error('Model has too many triangles');
    }
    for (const slot of object.paint) paint.push(slot);
    for (const c of object.components) emit(c.key, matrix.clone().multiply(c.matrix), depth + 1);
  };
  items.forEach((i) => emit(i.key, i.matrix, 0));
  if (!out.length) throw new Error('This 3MF contains no printable mesh (export the model, not a sliced plate)');
  return { triangles: new Float32Array(out), paint: Uint8Array.from(paint) };
}

/** A standard 3MF with Bambu Studio's per-triangle paint. */
export function export3mf(t: Triangles, paint: Uint8Array): Uint8Array {
  const ids = new Map<string, number>();
  const vertices: string[] = [], triangles: string[] = [];
  for (let f = 0; f < paint.length; f++) {
    const v = [0, 3, 6].map((k) => {
      const [x, y, z] = [t[f * 9 + k], t[f * 9 + k + 1], t[f * 9 + k + 2]].map((n) => +n.toFixed(4));
      const key = `${x} ${y} ${z}`;
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, (id = ids.size)); vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`); }
      return id;
    });
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const code = paint[f] ? ` paint_color="${PAINT_CODES[paint[f]]}"` : '';
    triangles.push(`<triangle v1="${v[0]}" v2="${v[1]}" v3="${v[2]}"${code}/>`);
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">Painted in A1 Studio</metadata>
<resources><object id="1" type="model"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object></resources>
<build><item objectid="1"/></build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  });
}

/* Built-in practice shapes (our own). */
const soup = (g: THREE.BufferGeometry) => new Float32Array(g.toNonIndexed().getAttribute('position').array);
export const SAMPLES: Record<string, () => Triangles> = {
  Vase: () => {
    const profile = Array.from({ length: 48 }, (_, i) => { const h = (i / 47) * 80; return new THREE.Vector2(22 + 9 * Math.sin((h / 80) * Math.PI * 1.6) - (h / 80) * 5, h); });
    const g = new THREE.LatheGeometry([new THREE.Vector2(0.1, 0), ...profile], 96);
    g.rotateX(Math.PI / 2);
    return settle(soup(g));
  },
  Cube: () => settle(soup(new THREE.BoxGeometry(50, 50, 50, 12, 12, 12))),
  Ball: () => settle(soup(new THREE.IcosahedronGeometry(32, 20))),
  Knot: () => settle(soup(new THREE.TorusKnotGeometry(24, 7, 220, 24))),
};
