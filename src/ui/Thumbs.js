import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PRESETS } from '../vehicles/presets.js';
import { Vehicle } from '../physics/Vehicle.js';
import { CarView, loadModel } from '../render/CarView.js';

// ---------------------------------------------------------------- track outlines
/** facts about a map for its card: length, corners, climb, kind */
export function trackFacts(map) {
  const P = map.trackPoints || [];
  let len = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); lo = Math.min(lo, a[2] ?? 0); hi = Math.max(hi, a[2] ?? 0); }
  return { length: map.length || len, corners: Object.keys(map.corners || {}).length, climb: Number.isFinite(hi - lo) ? hi - lo : 0 };
}

/** the circuit drawn from its own centreline: the lap direction, the start line and the tarmac width to scale */
export function trackThumb(map, w = 320, h = 190) {
  const c = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
  c.width = w * dpr; c.height = h * dpr; c.className = 'track-art';
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const P = map.trackPoints || [];
  if (P.length < 3) return c;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const pad = 18, k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0));
  const ox = (w - (x1 - x0) * k) / 2, oz = (h - (z1 - z0) * k) / 2;
  const X = (x) => ox + (x - x0) * k, Z = (z) => oz + (z - z0) * k;
  const path = () => { g.beginPath(); P.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.closePath(); };
  const tw = Math.max(2.5, Math.min(7, (map.trackWidth || 12) * k * 1.6));
  g.lineJoin = 'round'; g.lineCap = 'round';
  path(); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = tw + 5; g.stroke();          // shadow
  path(); g.strokeStyle = '#3a414b'; g.lineWidth = tw + 2.5; g.stroke();               // kerb edge
  path(); g.strokeStyle = '#e9edf1'; g.lineWidth = tw; g.stroke();                     // tarmac
  // the start line and the direction of the lap
  const [ax, az] = P[0], [bx, bz] = P[Math.min(P.length - 1, 3)], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
  g.strokeStyle = '#ffd23f'; g.lineWidth = 3; g.lineCap = 'butt';
  g.beginPath(); g.moveTo(X(ax) + nx * (tw + 4), Z(az) + nz * (tw + 4)); g.lineTo(X(ax) - nx * (tw + 4), Z(az) - nz * (tw + 4)); g.stroke();
  const ahead = P[Math.min(P.length - 1, Math.max(4, Math.round(P.length * 0.04)))], hx = X(ahead[0]) + nx * (tw + 9), hz = Z(ahead[1]) + nz * (tw + 9);
  const ang = Math.atan2(dz, dx);
  g.save(); g.translate(hx, hz); g.rotate(ang); g.fillStyle = '#ffd23f';
  g.beginPath(); g.moveTo(5, 0); g.lineTo(-4, -4); g.lineTo(-4, 4); g.closePath(); g.fill(); g.restore();
  return c;
}

// ---------------------------------------------------------------- car previews
// A small renderer of its own (same tone mapping as the game, a studio environment for the paint and glass), so the
// pictures come out right without touching the game's view. Each car is pictured once and kept for the session.
const carShots = new Map();
let studio = null;
function makeStudio() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(640, 360, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4250, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-4, 7, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb9d7ff, 1.4); rim.position.set(5, 3, -6); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.1, 100);
  return { renderer, scene, camera, floor };
}

const FRAMES = 36;
const frameJobs = new Map();
let queue = Promise.resolve();

/** the pictures of preset i turning once round on the spot (data URLs, frame 0 is the three-quarter front view); built the first time it is asked for */
export function carFrames(app, i) {
  if (frameJobs.has(i)) return frameJobs.get(i);
  const job = (queue = queue.then(async () => {
    const cfg = structuredClone(PRESETS[i]);
    if (cfg.model?.url) await loadModel(cfg.model.url).catch(() => null);
    studio ??= makeStudio();
    const { renderer, scene, camera, floor } = studio;
    const v = new Vehicle(cfg, app.world);
    v.reset(new THREE.Vector3(0, cfg.body.cgHeight ?? 0.4, 0), 0);
    for (const w of v.wheels) { w.compression = w.prevCompression = w.staticComp; w.steer = 0.18 * (w.axle === 'front' ? 1 : 0); }
    const view = new CarView(scene); view.build(v); view.update(v, 0);
    view.blob.visible = false; view.pool.visible = false;
    const { length: L, height: H, width: W } = cfg.body.dimensions;
    // stand the car on the floor whatever its resting ride height
    view.group.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(view.group); view.group.position.y -= bb.min.y;
    floor.scale.set(Math.max(L, W) * 0.62, Math.max(L, W) * 0.62, 1);
    const d = Math.max(L * 1.55, 3.2);
    camera.position.set(-d * 0.72, d * 0.34 + H * 0.2, d * 0.78); camera.lookAt(0, H * 0.42, L * 0.02); camera.updateProjectionMatrix();
    const urls = [];
    for (let f = 0; f < FRAMES; f++) {
      view.group.rotation.y = (f / FRAMES) * Math.PI * 2;
      renderer.render(scene, camera);
      urls.push(renderer.domElement.toDataURL('image/png'));
      if (f === 0) carShots.set(i, Promise.resolve(urls[0]));
      await new Promise((r) => setTimeout(r, 0));
    }
    scene.remove(view.group, view.blob, view.pool);
    return urls;
  }).catch(() => []));
  frameJobs.set(i, job);
  return job;
}

/** a still picture (data URL) of preset i: the first turntable frame, built on its own so the cards fill in quickly */
export function carShot(app, i) {
  if (carShots.has(i)) return carShots.get(i);
  const p = (async () => { carFrames(app, i); return (await frameJobs.get(i))[0]; })();
  carShots.set(i, p);
  return p;
}

/** the car's class, for its card */
export function carClass(cfg) {
  return { proto: 'Prototype', cigar: cfg.engine?.cylinders >= 8 ? 'Classic GP' : 'Roadster', gt3: 'GT', f1: 'Single-seater', kart: 'Kart', buggy: 'Off-road buggy' }[cfg.style] ?? 'Vehicle';
}
