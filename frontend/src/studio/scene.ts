import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** A Z-up scene with a 256 mm build plate, matching the printer's coordinates. */
export function createScene(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.appendChild(renderer.domElement);
  renderer.domElement.style.touchAction = 'none';
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 4000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(1, -1, 2);
  scene.add(sun);
  const grid = new THREE.GridHelper(256, 16, 0x64748b, 0x334155);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(128, 128, -0.05);
  scene.add(grid);

  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  const frame = (box: THREE.Box3) => {
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 10);
    controls.target.copy(centre);
    camera.position.copy(centre).add(new THREE.Vector3(0.8, -1.2, 0.8).normalize().multiplyScalar(radius * 3.2));
    controls.update();
    resize();
  };
  frame(new THREE.Box3(new THREE.Vector3(68, 68, 0), new THREE.Vector3(188, 188, 40)));

  /** Look at the current target from a direction, keeping the distance. */
  const look = (direction: [number, number, number]) => {
    const distance = camera.position.distanceTo(controls.target);
    camera.position.copy(controls.target).add(new THREE.Vector3(...direction).normalize().multiplyScalar(distance));
    controls.update();
    render();
  };

  const dispose = () => {
    observer.disconnect();
    controls.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
  return { renderer, scene, camera, controls, render, frame, look, dispose };
}
