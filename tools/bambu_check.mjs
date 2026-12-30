// Run from frontend/ by verify_with_bambu_studio.sh.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(`${process.cwd()}/package.json`);
const { JSDOM } = require('jsdom');
const { strFromU8, unzipSync } = require('fflate');
globalThis.DOMParser = new JSDOM('').window.DOMParser;
const { export3mf, load3mf, repaint3mf, SAMPLES } = await import(`${process.cwd()}/src/studio/mesh.ts`);
const [step, dir] = process.argv.slice(2);
const buffer = (data) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);

if (step === 'models') {
  for (const name of ['Cube', 'Ball']) {
    const t = SAMPLES[name]();
    writeFileSync(`${dir}/${name}.3mf`, export3mf(t, new Uint8Array(t.length / 9)));
  }
} else {
  const data = readFileSync(`${dir}/project.3mf`);
  const { triangles: t, paint, source } = load3mf(buffer(data));
  let top = 0;
  for (let i = 2; i < t.length; i += 3) top = Math.max(top, t[i]);
  for (let f = 0; f < paint.length; f++) if (t[f * 9 + 2] + t[f * 9 + 5] + t[f * 9 + 8] > 1.5 * top) paint[f] = 1;
  const out = repaint3mf(source, paint);
  writeFileSync(`${dir}/repainted.3mf`, out);
  const before = unzipSync(data), after = unzipSync(out);
  for (const name of Object.keys(before)) {
    const same = strFromU8(before[name]) === strFromU8(after[name]).replace(/ paint_color="[0-9A-F]+"/g, '');
    if (!same) throw new Error(`${name} changed beyond the paint`);
  }
  console.log(`OK painted ${paint.filter((v) => v === 1).length} of ${paint.length} triangles; only paint changed`);
}
