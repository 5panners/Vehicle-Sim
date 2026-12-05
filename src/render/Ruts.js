import * as THREE from 'three';

// Ruts: the tracks an off-road buggy's tyres press into loose ground. A ribbon follows each wheel, shaded as a
// trench (dark walls, tread blocks, a raised lip each side). It modulates the ground beneath it (below mid-grey darkens,
// above lightens), so it takes on the ground's own colour and lighting. Looks only: the physics ground is unchanged.
const SEGMENTS = 30000;        // ring buffer: the oldest tracks go first
const STEP = 0.35;             // metres of travel per segment
const TINT = {                 // surface -> what the floor of the rut multiplies the ground by
  Sand: [0.52, 0.42, 0.31], Grass: [0.42, 0.34, 0.24], Dirt: [0.40, 0.35, 0.30], Gravel: [0.52, 0.50, 0.47], Snow: [0.60, 0.68, 0.82],
};

/** the rut's cross-section (u, across) and tread (v, along): 0.5 is flat ground, below is in shadow, above catches light */
function profile() {
  const W = 64, H = 64, data = new Uint8Array(W * H * 4);
  const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W, v = (y + 0.5) / H;
    const grain = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1 - 0.5;   // crumbly, not painted on
    const ragged = 0.035 * Math.sin(v * Math.PI * 6 + (u < 0.5 ? 0 : 2)) + grain * 0.05;
    const c = Math.abs(u - 0.5) * 2 + ragged;                                         // 0 at the centre line, 1 at the edge
    let h = 0.5;
    h += ramp(0.66, 0.80, c) * (1 - ramp(0.80, 0.98, c)) * (u < 0.5 ? 0.12 : 0.34);   // thrown-up lips, the sunward one brighter
    const inside = 1 - ramp(0.58, 0.72, c);
    const side = ramp(0.15, 0.6, c);
    const wall = side * (u < 0.5 ? 0.24 : -0.06);                                     // one wall in deep shadow, the other catching light
    const lug = ramp(0.3, 0.7, 0.5 + 0.5 * Math.sin((v * 2 + c * 0.35) * Math.PI * 2)) * 0.09;   // soft tread blocks
    h -= inside * Math.max(0.04, Math.min(0.5, 0.25 + wall + lug + grain * 0.14));
    const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = Math.round(h * 255); data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, W, H);
  t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

export class Ruts {
  constructor(scene) {
    this.pos = new Float32Array(SEGMENTS * 12); this.uv = new Float32Array(SEGMENTS * 8); this.col = new Float32Array(SEGMENTS * 16);
    this.next = 0; this.used = 0; this.last = new WeakMap();
    const idx = new Uint32Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) { const a = i * 4; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
    const g = this.geo = new THREE.BufferGeometry();
    for (const [name, arr, n] of [['position', this.pos, 3], ['uv', this.uv, 2], ['color', this.col, 4]])
      g.setAttribute(name, new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,   // result = 2 x ground x this
      uniforms: { map: { value: profile() } },
      vertexShader: `attribute vec4 color; varying vec4 vC; varying vec2 vUv; varying float vD;
        void main(){ vC = color; vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; varying vec2 vUv; varying float vD;
        void main(){ float h = texture2D(map, vUv).r;
          vec3 m = h < 0.5 ? mix(vec3(1.0), vC.rgb, (0.5 - h) * 2.0) : vec3(1.0 + (h - 0.5) * 0.55);
          float k = vC.a * (1.0 - smoothstep(90.0, 170.0, vD));          // fade out far away (into the haze)
          gl_FragColor = vec4(0.5 * mix(vec3(1.0), m, k), 1.0); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1; this.mesh.userData.noBatch = true;
    scene.add(this.mesh);
  }

  _wheel(w, world) {
    if (!w.contact || !w.surface) { this.last.delete(w); return; }
    const tint = TINT[w.surface.name]; if (!tint) { this.last.delete(w); return; }
    const p = w.contactPoint, prev = this.last.get(w);
    const dist = prev ? Math.hypot(p.x - prev.x, p.z - prev.z) : 0;
    if (prev && dist < STEP) return;
    const fresh = !prev || dist > 2;                       // first touch, or the car was moved: start a new track
    // the ribbon lies across the direction of travel, so it stays a track even when the car is sliding sideways
    let dx = fresh ? w.long.x : p.x - prev.x, dz = fresh ? w.long.z : p.z - prev.z;
    const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
    const front = w.axle === 'front', half = w.wcfg.width * (front ? 0.7 : 0.85), lx = dz * half, rx = -dz * half, lz = -dx * half, rz = dx * half;
    const cur = {
      x: p.x, z: p.z, v: fresh ? 0 : prev.v + dist / 0.7,
      l: [p.x + lx, world.heightAt(p.x + lx, p.z + lz) + 0.02, p.z + lz],
      r: [p.x + rx, world.heightAt(p.x + rx, p.z + rz) + 0.02, p.z + rz],
      // deeper where the tyre is spinning or sliding
      depth: (front ? 0.3 : 0.5) + (front ? 0.12 : 0.2) * Math.min(1, Math.hypot(w.omega * w.radius - w.vx, w.vy) / 4),   // the lighter front barely marks
    };
    this.last.set(w, cur);
    if (fresh) return;
    // a slide or a reversal can flip left and right: keep the quad untwisted
    const flip = (prev.r[0] - prev.l[0]) * (cur.r[0] - cur.l[0]) + (prev.r[2] - prev.l[2]) * (cur.r[2] - cur.l[2]) < 0;
    const l = flip ? cur.r : cur.l, r = flip ? cur.l : cur.r;
    cur.l = l; cur.r = r;
    const i = this.next; this.next = (this.next + 1) % SEGMENTS; this.used = Math.max(this.used, i + 1);
    this.pos.set(prev.l, i * 12); this.pos.set(prev.r, i * 12 + 3); this.pos.set(l, i * 12 + 6); this.pos.set(r, i * 12 + 9);
    this.uv.set([0, prev.v, 1, prev.v, 0, cur.v, 1, cur.v], i * 8);
    for (let k = 0; k < 4; k++) this.col.set([tint[0], tint[1], tint[2], k < 2 ? prev.depth : cur.depth], i * 16 + k * 4);
    const a = this.geo.attributes;
    a.position.addUpdateRange(i * 12, 12); a.uv.addUpdateRange(i * 8, 8); a.color.addUpdateRange(i * 16, 16);   // upload only what changed
    a.position.needsUpdate = a.uv.needsUpdate = a.color.needsUpdate = true;
    this.geo.setDrawRange(0, this.used * 6);
  }

  /** cars: [{ vehicle }] — only buggies cut ruts */
  update(cars, world) {
    for (const { vehicle } of cars) if (vehicle.config.style === 'buggy') for (const w of vehicle.wheels) this._wheel(w, world);
  }
}
