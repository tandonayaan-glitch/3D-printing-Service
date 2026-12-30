// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { export3mf, load3mf, loadStl, neighbours, repaint3mf, SAMPLES, settle, subdivide, UNTOUCHED } from '../src/studio/mesh';

const buffer = (data: Uint8Array) => data.slice().buffer as ArrayBuffer;
const tri = (a: number, b: number, c: number, extra = '') => `<triangle v1="${a}" v2="${b}" v3="${c}"${extra}/>`;
const vertices = '<vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/></vertices>';

/** A small project: two instances of one object (in its own file), a modifier part, plates and settings. */
function project() {
  const files = {
    '3D/3dmodel.model': `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
<metadata name="Application">BambuStudio-02.00</metadata><resources><object id="2"><components><component p:path="/3D/Objects/object_1.model" objectid="1"/><component p:path="/3D/Objects/object_1.model" objectid="9"/></components></object></resources>
<build><item objectid="2"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 40 0 0"/></build></model>`,
    '3D/Objects/object_1.model': `<?xml version="1.0"?><model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
<object id="1"><mesh>${vertices}<triangles>${tri(0, 2, 1)}${tri(0, 1, 3, ' paint_color="8"')}${tri(0, 3, 2, ' paint_color="1C3"')}${tri(1, 2, 3)}</triangles></mesh></object>
<object id="9"><mesh>${vertices}<triangles>${tri(0, 2, 1)}</triangles></mesh></object></resources></model>`,
    'Metadata/model_settings.config': '<config><object id="2"><metadata key="extruder" value="3"/><part id="9" subtype="negative_part"/></object><plate><metadata key="plater_id" value="1"/></plate></config>',
    'Metadata/project_settings.config': JSON.stringify({ filament_colour: ['#111111', '#222222FF', '#333333'], layer_height: '0.2' }),
    'Metadata/plate_1.png': 'not really a picture',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

describe('opening a 3MF project', () => {
  const loaded = load3mf(buffer(project()));
  it('shows both instances, skips modifier parts and reads the colours', () => {
    expect(loaded.paint.length).toBe(8);
    expect(loaded.source.colours).toEqual(['#111111', '#222222', '#333333']);
  });
  it('shows explicit paint, else the object filament', () => {
    // unpainted -> filament 3 (index 2), "8" -> filament 2, partly painted -> kept, shown in the object filament
    expect(loaded.source.under[2]).toBe(2);
    expect(Array.from(loaded.paint.slice(0, 4))).toEqual([2, 1, UNTOUCHED, 2]);
  });
  it('links the copies of each triangle', () => {
    expect(loaded.source.twin[0]).toBe(4);
    expect(loaded.source.twin[4]).toBe(0);
  });
});

describe('saving paint back into the project', () => {
  it('returns byte-identical entries when nothing was painted', () => {
    const original = unzipSync(project()), loaded = load3mf(buffer(project()));
    const saved = unzipSync(repaint3mf(loaded.source, loaded.paint));
    expect(saved).toEqual(original);
  });
  it('changes only the painted triangles, keeping partial paint and everything else', () => {
    const original = unzipSync(project()), loaded = load3mf(buffer(project()));
    loaded.paint[0] = loaded.paint[4] = 3;
    loaded.paint[1] = loaded.paint[5] = 0; // back to filament 1 has to be written explicitly
    const saved = unzipSync(repaint3mf(loaded.source, loaded.paint));
    expect(Object.keys(saved)).toEqual(Object.keys(original));
    for (const name of Object.keys(original).filter((n) => n !== '3D/Objects/object_1.model')) expect(saved[name]).toEqual(original[name]);
    const text = strFromU8(saved['3D/Objects/object_1.model']);
    expect(text).toContain(tri(0, 2, 1, ' paint_color="1C"'));
    expect(text).toContain(tri(0, 1, 3, ' paint_color="4"'));
    expect(text).toContain('paint_color="1C3"');
    expect(load3mf(buffer(zipSync(saved))).paint).toEqual(loaded.paint);
  });
  it('replaces partial paint even when painted with the filament it was shown in', () => {
    const loaded = load3mf(buffer(project()));
    loaded.paint[2] = loaded.paint[6] = 2;
    const text = strFromU8(unzipSync(repaint3mf(loaded.source, loaded.paint))['3D/Objects/object_1.model']);
    expect(text).not.toContain('paint_color="1C3"');
    expect(text).toContain(tri(0, 3, 2, ' paint_color="0C"'));
  });
  it('rejects files that hold no printable mesh', () => {
    expect(() => load3mf(buffer(zipSync({ 'Metadata/plate_1.gcode': strToU8('G28') })))).toThrow(/No model/);
  });
});

describe('meshes', () => {
  it('writes a new 3MF for STL-style meshes that reads back the same', () => {
    const cube = SAMPLES.Cube(), paint = new Uint8Array(cube.length / 9);
    paint[0] = 1; paint[1] = 2;
    const loaded = load3mf(buffer(export3mf(cube, paint)));
    expect(loaded.paint).toEqual(paint);
    expect(loaded.triangles.length).toBe(cube.length);
  });
  it('centres models on the plate', () => {
    const t = settle(new Float32Array([0, 0, 5, 10, 0, 5, 0, 10, 5]));
    expect([t[0], t[1], t[2], t[3]]).toEqual([123, 123, 0, 133]);
  });
  it('splits each triangle into four and finds neighbours', () => {
    const cube = SAMPLES.Cube();
    expect(subdivide(cube).length).toBe(cube.length * 4);
    expect(neighbours(cube).every((n) => n.length === 3)).toBe(true);
  });
  it('reads ASCII STL', () => {
    const stl = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a\n';
    expect(loadStl(buffer(strToU8(stl))).length).toBe(9);
  });
});
