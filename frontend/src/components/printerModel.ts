/** An original 3D illustration of an A1-style printer with a four-spool holder. Units are centimetres. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { orderSegments, type PreviewState, type Segment } from '../lib/playback';
import type { Telemetry } from '../lib/types';

export interface PrinterModel {
  update: (t: Telemetry | null, online: boolean) => void;
  /** Play a print back on the model, or null to return to the live readings. */
  preview: (state: PreviewState | null) => void;
  dispose: () => void;
}

const BED_TOP = 5.2;
const PART_HEIGHT = 9;
const MM = 23.2 / 256;  // scene centimetres per printer millimetre, to fit the drawn plate
const SPOTS = [[-7.6, 7.4], [7.6, 7.4], [-7.6, -7.4], [7.6, -7.4]] as const;
const HOLDER = { x: 35, y: 17.5, z: -3, yaw: 0.98 };

function canvasTexture(size: number, paint: (c: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Fine speckle, like a textured build plate. */
const speckle = () => canvasTexture(256, (c, s) => {
  c.fillStyle = '#4a4c51';
  c.fillRect(0, 0, s, s);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5000; i++) {
    c.fillStyle = random() > 0.5 ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.25)';
    c.fillRect(random() * s, random() * s, 2, 2);
  }
  c.strokeStyle = 'rgba(255,255,255,.18)';
  c.lineWidth = 2;
  c.strokeRect(14, 14, s - 28, s - 28);
});

/** A small touchscreen face: a part icon and a row of buttons. */
const screenFace = () => canvasTexture(256, (c, s) => {
  c.fillStyle = '#0b0c0f';
  c.fillRect(0, 0, s, s);
  c.fillStyle = '#e8eaee';
  c.beginPath(); c.arc(s / 2, 84, 26, Math.PI, 0); c.fill();
  c.fillRect(s / 2 - 40, 92, 80, 14);
  for (let i = 0; i < 4; i++) { c.fillStyle = '#2a2d35'; c.fillRect(14 + i * 60, 168, 48, 62); c.fillStyle = '#aeb4c0'; c.fillRect(28 + i * 60, 188, 20, 16); }
});

export function createPrinter(host: HTMLElement, view: 'printer' | 'ams', onPick: (slot: number) => void): PrinterModel {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.localClippingEnabled = true;
  // The canvas follows its box and never stretches it.
  host.style.position = 'relative';
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.6;
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(18, 55, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 140 });
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x9db4ff, 1.1);
  rim.position.set(-30, 20, -30);
  scene.add(rim);

  const mat = (color: THREE.ColorRepresentation, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const aluminium = mat(0xc9ccd1, 0.34, 0.75);
  const silver = mat(0xd3d5d8, 0.42, 0.35);  // the light grey of the frame
  const charcoal = mat(0x565960, 0.5, 0.3);
  const yellow = mat(0xe5b80b, 0.4, 0.4);
  const steel = mat(0xe8eaee, 0.18, 1);
  const black = mat(0x111216, 0.45, 0.1);
  const brass = mat(0xc99a45, 0.3, 1);
  const tube = new THREE.MeshPhysicalMaterial({ color: 0xf4f6fa, roughness: 0.2, transparent: true, opacity: 0.55, clearcoat: 1 });

  const root = new THREE.Group();
  scene.add(root);
  const add = <T extends THREE.BufferGeometry>(geometry: T, material: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0, parent: THREE.Object3D = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, r: number, material: THREE.Material | THREE.Material[], x: number, y: number, z: number, parent?: THREE.Object3D) =>
    add(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2)), material, x, y, z, parent);
  const cylinder = (r: number, length: number, material: THREE.Material, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', parent?: THREE.Object3D) => {
    const mesh = add(new THREE.CylinderGeometry(r, r, length, 36), material, x, y, z, parent);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    return mesh;
  };

  // -- printer -------------------------------------------------------------
  const gantry = new THREE.Group();
  const head = new THREE.Group();
  const bed = new THREE.Group();
  const fan = new THREE.Group();
  const bedEdge = mat(0x3a3d44, 0.5, 0.4, { emissive: 0xff7a1a, emissiveIntensity: 0 });
  const nozzle = mat(0xc99a45, 0.3, 1, { emissive: 0xff5a00, emissiveIntensity: 0 });
  const screen = mat(0x07080a, 0.08, 0.3, { emissive: 0x6d6ff5, emissiveIntensity: 0 });
  const bar = mat(0x6d6ff5, 0.4, 0, { emissive: 0x6d6ff5, emissiveIntensity: 1.4 });
  let progressBar: THREE.Mesh | null = null;
  let vase: THREE.Mesh | null = null;
  // A print being played back: one small bar per extrusion, revealed in order.
  let shown: PreviewState | null = null;
  let segments: Segment[] = [];
  let paths: THREE.InstancedMesh | null = null;
  const dropPaths = () => {
    if (!paths) return;
    bed.remove(paths);
    paths.geometry.dispose();
    (paths.material as THREE.Material).dispose();
    paths.dispose();
    paths = null;
    segments = [];
  };
  const buildPaths = (state: PreviewState) => {
    dropPaths();
    if (!state.path) return;
    segments = orderSegments(state.path.tools);
    const heights = [...new Set(segments.map((s) => s.z))];
    const layer = heights.length > 1 ? (heights[heights.length - 1] - heights[0]) / (heights.length - 1) : 0.2;
    paths = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.45 }), segments.length);
    const piece = new THREE.Object3D();
    const colour = new THREE.Color();
    const fallback = Object.values(state.colours)[0] ?? '#10b981';
    segments.forEach((s, i) => {
      const dx = (s.x1 - s.x0) * MM, dy = (s.y1 - s.y0) * MM;
      piece.position.set(((s.x0 + s.x1) / 2 - 128) * MM, BED_TOP + (s.z - layer / 2) * MM, (128 - (s.y0 + s.y1) / 2) * MM);
      piece.rotation.set(0, Math.atan2(dy, dx), 0);
      piece.scale.set(Math.hypot(dx, dy) + 0.45 * MM, layer * MM, 0.5 * MM);
      piece.updateMatrix();
      paths!.setMatrixAt(i, piece.matrix);
      paths!.setColorAt(i, colour.set(state.colours[s.tool + 1] ?? fallback));
    });
    paths.frustumCulled = false;
    bed.add(paths);
  };
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), BED_TOP);
  const partMaterial = new THREE.MeshPhysicalMaterial({ color: 0x10b981, roughness: 0.42, clearcoat: 0.25, side: THREE.DoubleSide, clippingPlanes: [clip], clipShadows: true });
  if (view === 'printer') {
    // frame: foot bar, rectangular uprights with grey caps, top beam
    box(35, 3.2, 7, 1.2, silver, 0, 1.6, -5);
    for (const x of [-14.8, 14.8]) {
      box(3.4, 30, 3.6, 0.5, silver, x, 17.5, -5);
      box(0.55, 27, 0.2, 0.1, charcoal, x, 17.5, -3.15);
      box(3.6, 2.6, 3.8, 0.7, charcoal, x, 33, -5);
      box(4.6, 3.6, 5.4, 1, charcoal, x, 3.6, -5);
    }
    box(29, 2.4, 2.8, 0.5, silver, 0, 33, -5);
    // cable down the back of the right upright
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[17.2, 27, -4], [18.2, 20, -3], [17.6, 9, -3], [16, 3, -1]].map((v) => new THREE.Vector3(...v))), 50, 0.42, 10), black);
    // bed axis: light grey base, rails, carriage, dark plate
    box(17, 3.4, 30, 1.6, silver, 0, 1.7, 4);
    box(1.4, 0.2, 26, 0.08, black, -4.2, 3.45, 3);
    box(1.4, 0.2, 26, 0.08, black, 4.2, 3.45, 3);
    for (const x of [-4.2, 4.2]) cylinder(0.35, 27, steel, x, 3.6, 3, 'z');
    box(11, 0.9, 9, 0.35, black, 0, 3.8, 0, bed);
    box(23.6, 0.6, 23.6, 0.25, bedEdge, 0, 4.45, 0, bed);
    const plate = mat(0xffffff, 0.6, 0.45, { map: speckle() });
    box(23.2, 0.28, 23.2, 0.12, plate, 0, 4.98, 0, bed);
    box(6, 0.28, 1.8, 0.12, plate, 0, 4.98, 12.3, bed);
    // the part, layer by layer
    const profile = [[0, 0], [3, 0], [4.3, 1.6], [4.6, 3.6], [3.6, 5.6], [2.5, 6.9], [2.7, 8], [3.5, 9]].map(([r, y]) => new THREE.Vector2(r, y));
    const smooth = new THREE.SplineCurve(profile).getPoints(90).map((p, i) => new THREE.Vector2(Math.max(0, p.x + (i % 2 ? 0.035 : -0.035)), p.y));
    vase = add(new THREE.LatheGeometry(smooth, 72), partMaterial, 0, BED_TOP, 0, bed);
    root.add(bed);
    // small tilted touchscreen at the front right corner
    const panel = new THREE.Group();
    panel.position.set(9.4, 4.4, 19);
    panel.rotation.set(-0.5, 0, 0);
    box(10, 6.6, 1.6, 0.8, silver, 0, 0, 0, panel);
    box(8.4, 5.2, 0.2, 0.1, screen, 0, 0, 0.8, panel);
    const face = add(new THREE.PlaneGeometry(8, 4.8), new THREE.MeshBasicMaterial({ map: screenFace(), toneMapped: false }), 0, 0, 0.93, panel);
    face.castShadow = false;
    progressBar = box(7, 0.25, 0.06, 0.02, bar, 0, -1, 0.98, panel);
    root.add(panel);
    // X gantry: a silver rail that carries on past the left upright
    box(40, 3.6, 2, 0.5, silver, -2, 0, -2.4, gantry);
    box(38, 1, 0.2, 0.08, aluminium, -2, 0, -1.35, gantry);
    for (let x = -18; x < 12; x += 1.5) box(0.12, 0.5, 0.05, 0.02, charcoal, x, 0, -1.24, gantry);
    box(4.6, 5, 4.6, 0.8, silver, 14.8, 0, -4.2, gantry);
    box(4.6, 5, 4.6, 0.8, silver, -14.8, 0, -4.2, gantry);
    box(4.4, 3.8, 2.6, 0.5, silver, 17.6, 0, -2.2, gantry);
    // wiper at the far left end
    box(3.4, 1.6, 2.4, 0.3, black, -23, -0.6, -2, gantry);
    box(1.6, 2.6, 1.8, 0.3, charcoal, -21.6, -0.2, -2.2, gantry);
    // toolhead: squared silver cover with a round dial, hotend below
    box(5.4, 6.8, 4, 0.9, silver, 0, 0.3, 0.8, head);
    box(3.2, 2, 2.6, 0.3, aluminium, 0, 4.5, 0.6, head);
    cylinder(1.55, 0.5, black, 0, 0.3, 2.9, 'z', head);
    fan.position.set(0, 0.3, 3.2);
    add(new THREE.TorusGeometry(1.05, 0.16, 10, 36), yellow, 0, 0, 0, fan);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Group();
      spoke.rotation.z = (i / 3) * Math.PI * 2;
      box(0.22, 0.95, 0.14, 0.05, yellow, 0, 0.5, 0, spoke);
      fan.add(spoke);
    }
    cylinder(0.3, 0.3, steel, 0, 0, 0.05, 'z', fan);
    head.add(fan);
    box(5, 1.6, 3.6, 0.4, charcoal, 0, -3.7, 0.9, head);
    box(1.8, 0.8, 1.8, 0.15, aluminium, 0, -4.55, 0.9, head);
    add(new THREE.CylinderGeometry(0.55, 0.1, 0.9, 24), nozzle, 0, -5.15, 0.9, head);
    cylinder(0.5, 1.4, charcoal, 0, 6, 0.6, 'y', head);
    head.position.z = -1;
    gantry.add(head);
    root.add(gantry);
  }

  // -- spool holder --------------------------------------------------------
  const holder = new THREE.Group();
  const at = view === 'ams' ? { x: 0, y: HOLDER.y, z: 0 } : HOLDER;
  holder.position.set(at.x, at.y, at.z);
  holder.rotation.y = HOLDER.yaw;  // seen at an angle, so the wound filament shows
  root.add(holder);
  const stand = mat(0xb9bcc2, 0.45, 0.35);
  const hubLight = mat(0x6d6ff5, 0.3, 0, { emissive: 0x6d6ff5, emissiveIntensity: 1.2 });
  // splayed feet and a tapering spine behind the spools
  for (const [x, z] of [[-6, 4], [6, 4], [0, -9]]) {
    const length = Math.hypot(x, z + 3);
    const leg = box(2.2, 1.2, length, 0.5, stand, x / 2, -16.6, (z - 3) / 2, holder);
    leg.rotation.y = Math.atan2(x, z + 3);
    cylinder(1.3, 0.7, charcoal, x, -17, z, 'y', holder);
  }
  box(4.4, 24, 2.6, 1.1, silver, 0, -5, -4, holder);
  cylinder(3, 4.4, silver, 0, 0, -3, 'z', holder);
  // feeder units on top, with brass couplers
  for (const x of [-3.6, 3.6]) {
    box(1.6, 8, 1.8, 0.6, silver, x * 0.55, 9, -4, holder).rotation.z = -x * 0.07;
    cylinder(2.1, 4.2, charcoal, x, 14.2, -3.2, 'y', holder);
    cylinder(1.5, 0.6, black, x, 16.5, -3.2, 'y', holder);
    cylinder(0.7, 1.4, brass, x, 12, -1.8, 'z', holder);
    cylinder(0.45, 1.2, steel, x, 17.2, -3.2, 'y', holder);
  }

  // perforated translucent flanges
  const flangeShape = new THREE.Shape().absarc(0, 0, 7.2, 0, Math.PI * 2, false);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    flangeShape.holes.push(new THREE.Path().absarc(Math.cos(a) * 4.5, Math.sin(a) * 4.5, 1.55, 0, Math.PI * 2, true));
  }
  flangeShape.holes.push(new THREE.Path().absarc(0, 0, 2, 0, Math.PI * 2, true));
  const flange = new THREE.ExtrudeGeometry(flangeShape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.1, bevelSegments: 2, curveSegments: 56 });
  const dots = canvasTexture(256, (c, s) => {
    c.fillStyle = '#d9dce1'; c.fillRect(0, 0, s, s);
    c.fillStyle = '#9ea3ad';
    for (let y = 0; y < s; y += 12) for (let x = (y / 12) % 2 ? 6 : 0; x < s; x += 12) { c.beginPath(); c.arc(x, y, 2.6, 0, Math.PI * 2); c.fill(); }
  });
  dots.wrapS = dots.wrapT = THREE.RepeatWrapping;
  dots.repeat.set(0.09, 0.09);  // shape UVs are in centimetres
  const flangeFront = new THREE.MeshPhysicalMaterial({ map: dots, roughness: 0.2, transparent: true, opacity: 0.3, clearcoat: 1, depthWrite: false });
  const flangeBack = new THREE.MeshPhysicalMaterial({ map: dots, roughness: 0.35, clearcoat: 0.5 });
  // turns of filament across the width of the reel
  const turns: THREE.Vector2[] = [new THREE.Vector2(2.2, -2.5)];
  for (let i = 0; i <= 120; i++) turns.push(new THREE.Vector2(6.5 + Math.abs(Math.sin((i / 120) * Math.PI * 24)) * 0.22, -2.5 + (i / 120) * 5));
  turns.push(new THREE.Vector2(2.2, 2.5));
  const winding = new THREE.LatheGeometry(turns, 72);
  const windingFace = canvasTexture(256, (c, s) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(0,0,0,.16)';
    for (let r = 46; r < 126; r += 5) { c.beginPath(); c.arc(s / 2, s / 2, r, 0, Math.PI * 2); c.stroke(); }
  });

  const spools = SPOTS.map(([x, y], slot) => {
    const arm = box(1.8, Math.hypot(x, y), 1.4, 0.6, silver, x / 2, y / 2, -3.6, holder);
    arm.rotation.z = Math.atan2(-x, y);
    const group = new THREE.Group();
    group.position.set(x, y, 0);
    add(flange, flangeBack, 0, 0, -2.95, group);
    add(flange, flangeFront, 0, 0, 2.6, group).castShadow = false;
    const colour = new THREE.MeshPhysicalMaterial({ color: 0x888888, roughness: 0.36, clearcoat: 0.4 });
    add(winding, colour, 0, 0, 0, group).rotation.x = Math.PI / 2;
    const face = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.45, map: windingFace });
    add(new THREE.RingGeometry(2.2, 6.5, 64), face, 0, 0, 2.5, group);
    cylinder(2.1, 6.2, silver, 0, 0, 0, 'z', group);
    cylinder(1.1, 0.4, charcoal, 0, 0, 3.2, 'z', group);
    const ring = add(new THREE.TorusGeometry(7.55, 0.18, 10, 90), hubLight, 0, 0, 2.8, group);
    ring.visible = false;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, map: canvasTexture(96, (c, s) => {
      c.fillStyle = '#15161b'; c.beginPath(); c.arc(s / 2, s / 2, s / 2 - 4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#8b9099'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#fff'; c.font = 'bold 52px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(slot + 1), s / 2, s / 2 + 3);
    }) }));
    label.position.set(x < 0 ? -4.6 : 4.6, y < 0 ? -5 : 5, 3.6);
    label.scale.set(2.6, 2.6, 1);
    group.add(label);
    group.traverse((o) => { o.userData.slot = slot; });
    holder.add(group);
    return { group, colour, face, ring };
  });

  const floor = add(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;

  // Tubes are rebuilt whenever the toolhead or loaded slot moves.
  const feed = new THREE.Group();
  root.add(feed);
  const liveFilament = mat(0x888888, 0.4);
  const route = (points: [number, number, number][], radius: number, material: THREE.Material) =>
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 60, radius, 10), material, 0, 0, 0, feed);
  const clearFeed = () => { while (feed.children.length) { const child = feed.children[0] as THREE.Mesh; child.geometry.dispose(); feed.remove(child); } };

  const camera = new THREE.PerspectiveCamera(30, 1.25, 1, 1000);
  const bounds = view === 'ams'
    ? { centre: new THREE.Vector3(0, HOLDER.y, 0), radius: 19.5, from: new THREE.Vector3(0.1, 0.22, 1) }
    : { centre: new THREE.Vector3(11.5, 19, 3), radius: 33, from: new THREE.Vector3(0.22, 0.34, 1) };
  camera.position.copy(bounds.from.normalize().multiplyScalar(bounds.radius / Math.sin(THREE.MathUtils.degToRad(15)))).add(bounds.centre);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(bounds.centre);
  controls.enableZoom = controls.enablePan = false;
  controls.minPolarAngle = 0.6;
  controls.maxPolarAngle = 1.55;
  controls.update();
  renderer.domElement.style.touchAction = 'pan-y';  // the page still scrolls under a finger

  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  // click (not drag) on a spool
  let down = { x: 0, y: 0 };
  const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const release = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(spools.map((s) => s.group), true)[0];
    if (hit) onPick(hit.object.userData.slot);
  };
  renderer.domElement.addEventListener('pointerdown', press);
  renderer.domElement.addEventListener('pointerup', release);

  let frame = 0;
  let last = '';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const printedHeight = { now: 0 };
  /** Toolhead motion while printing, at about 30 frames a second. */
  let drawn = 0;
  const animate = (time: number) => {
    frame = requestAnimationFrame(animate);
    if (time - drawn < 33 || document.hidden) return;
    drawn = time;
    head.position.x = Math.sin(time / 420) * 3.4;
    bed.position.z = 1 + Math.sin(time / 610) * 2.2;
    fan.rotation.z -= 0.7;
    render();
  };

  let reading: [Telemetry | null, boolean] = [null, false];
  const update = (t: Telemetry | null, online: boolean) => {
    reading = [t, online];
    const printing = !shown && online && t?.gcode_state === 'RUNNING';
    const active = !!shown || (online && !!t && (t.busy || t.gcode_state === 'FINISH'));
    const progress = shown ? shown.progress
      : active && t ? Math.min(100, t.gcode_state === 'FINISH' ? 100 : t.progress ?? 0) / 100 : 0;
    const trays = (t?.trays ?? []).filter((x) => x.id !== 254).slice(0, 4);
    const loaded = t?.trays.find((x) => x.id === t.active_tray)?.color ?? null;
    const hot = online && (t?.nozzle_temp ?? 0) > 60;
    const key = JSON.stringify([printing, active, Math.round(progress * 200), trays.map((x) => x.color), t?.active_tray, hot, (t?.bed_temp ?? 0) > 40, online, shown?.id, shown?.progress]);
    if (key === last) return;
    last = key;

    spools.forEach((spool, i) => {
      const tray = trays[i];
      spool.group.visible = true;
      for (const m of [spool.colour, spool.face]) {
        m.color.set(tray?.color ?? '#4b4e56');
        m.transparent = !tray?.color;
        m.opacity = tray?.color ? 1 : 0.25;
      }
      spool.ring.visible = online && !!tray && t?.active_tray === tray.id;
    });
    partMaterial.color.set(loaded ?? '#10b981');
    liveFilament.color.set(loaded ?? '#d4d4d8');
    printedHeight.now = PART_HEIGHT * progress;
    if (vase) vase.visible = !shown?.path;
    let nozzleAt: Segment | null = null;
    if (paths) {
      paths.count = Math.round(segments.length * progress);
      nozzleAt = segments[Math.max(0, paths.count - 1)] ?? null;
      printedHeight.now = nozzleAt && paths.count ? nozzleAt.z * MM : 0;
    }
    if (shown) partMaterial.color.set(Object.values(shown.colours)[0] ?? loaded ?? '#10b981');
    clip.constant = BED_TOP + Math.max(printedHeight.now, -1);
    bedEdge.emissiveIntensity = online && (t?.bed_temp ?? 0) > 40 ? 0.55 : 0;
    nozzle.emissiveIntensity = hot ? 1.3 : 0;
    screen.emissiveIntensity = online ? 0.12 : 0;
    if (progressBar) {
      progressBar.visible = online && progress > 0;
      progressBar.scale.x = Math.max(progress, 0.02);
      progressBar.position.x = -3.7 * (1 - Math.max(progress, 0.02));
    }
    if (view === 'printer') {
      // the nozzle tip sits 5.6 below the rail
      const tip = active ? BED_TOP + printedHeight.now + 0.2 : BED_TOP + 13;
      gantry.position.y = Math.min(tip + 5.6, 31);
      clearFeed();
      const y = gantry.position.y;
      const world = (x: number, sy: number, z: number): [number, number, number] => {
        const v = new THREE.Vector3(x, sy, z).applyEuler(holder.rotation).add(holder.position);
        return [v.x, v.y, v.z];
      };
      // up and over from the toolhead, then across to the holder
      route([[0, y + 6.6, -0.4], [1, y + 13, -1.5], [7, Math.max(y + 14, 37), -4], [13, 36, -5], [17, 33.5, -5], world(-3.6, 17.6, -3.2)], 0.28, tube);
      const slot = trays.findIndex((x) => x.id === t?.active_tray);
      if (online && slot >= 0) {
        const [x, sy] = SPOTS[slot];
        const side = x < 0 ? -3.6 : 3.6;
        route([world(x * 0.8, sy + 5.8, 1), world(x * 0.55, Math.max(sy + 8, 6), 0), world(side, 12, -0.8)], 0.22, liveFilament);
      }
    }
    cancelAnimationFrame(frame);
    head.position.x = 0;
    bed.position.z = 1;
    if (nozzleAt) {
      // As on an A1, the toolhead moves across and the plate moves front to back.
      head.position.x = (nozzleAt.x1 - 128) * MM;
      bed.position.z = -0.1 - (128 - nozzleAt.y1) * MM;
    } else if (shown && progress > 0 && progress < 1) {
      head.position.x = Math.sin(progress * 900) * 3.4;
      bed.position.z = 1 + Math.sin(progress * 610) * 2.2;
    }
    if (printing && !still) frame = requestAnimationFrame(animate);
    render();
  };

  const dispose = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    controls.dispose();
    clearFeed();
    dropPaths();
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat() as THREE.MeshStandardMaterial[]) { m.map?.dispose(); m.dispose(); }
    });
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };

  const preview = (state: PreviewState | null) => {
    if (view !== 'printer') return;
    if (state?.id !== shown?.id || state?.path !== shown?.path) {
      if (state) buildPaths(state); else dropPaths();
    }
    shown = state;
    last = '';
    update(...reading);
  };

  update(null, false);
  return { update, preview, dispose };
}
