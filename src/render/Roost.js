import * as THREE from 'three';

// Roost: the sand, turf and stones an off-road buggy's rear tyres throw up when they spin on loose ground. The amount
// and the speed it leaves at both follow the wheelspin (how much faster the tyre surface moves than the ground under it).
const MAX = 5000;
const SPIN_MIN = 0.8;                       // m/s of wheelspin before anything is thrown
const DUST = { perSpin: 20, max: 240 };     // soft puffs a second per wheel (for each m/s of spin, and flat out)
const GRIT = { perSpin: 28, max: 380 };     // small solid bits a second per wheel
const COLOURS = {              // surface -> [colours to pick from]
  Sand: [[0.74, 0.57, 0.33], [0.60, 0.44, 0.24], [0.86, 0.71, 0.46]],
  Grass: [[0.24, 0.42, 0.10], [0.36, 0.55, 0.16], [0.30, 0.20, 0.09], [0.22, 0.14, 0.07]],   // torn blades and the soil under them
  Dirt: [[0.45, 0.31, 0.17], [0.33, 0.22, 0.11], [0.55, 0.40, 0.23]],
  Gravel: [[0.55, 0.50, 0.44], [0.42, 0.38, 0.33], [0.68, 0.63, 0.55]],
  Snow: [[0.95, 0.96, 0.98], [0.85, 0.88, 0.93]],
};

export class Roost {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3); this.vel = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4);
    this.size = new Float32Array(MAX); this.life = new Float32Array(MAX); this.floor = new Float32Array(MAX);
    this.soft = new Float32Array(MAX); this.peak = new Float32Array(MAX); this.max = new Float32Array(MAX);
    this.next = 0; this.alive = 0; this.owed = new WeakMap();
    const g = new THREE.BufferGeometry();
    for (const [name, arr, n] of [['position', this.pos, 3], ['color', this.col, 4], ['size', this.size, 1], ['soft', this.soft, 1]])
      g.setAttribute(name, new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { scale: { value: 800 } },
      // everything fades out close to the lens, so the plume never blocks a following camera
      vertexShader: `attribute float size; attribute float soft; attribute vec4 color; uniform float scale; varying vec4 vC; varying float vSoft;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vC = color; vC.a *= smoothstep(1.8, 6.0, -mv.z); vSoft = soft;
          gl_PointSize = min(size * scale / -mv.z, scale * mix(0.012, 0.16, soft)); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec4 vC; varying float vSoft; void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d)*4.0; if(r>1.0 || vC.a<=0.0) discard;
        float edge = vSoft > 0.5 ? (1.0-r)*(1.0-r) : 1.0 - smoothstep(0.4, 1.0, r); gl_FragColor = vec4(vC.rgb, vC.a*edge); }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false; this.points.userData.noBatch = true;
    scene.add(this.points);
  }

  _add(x, y, z, vx, vy, vz, c, soft, size, life, floor, alpha) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = soft ? 0 : alpha;
    this.soft[i] = soft ? 1 : 0; this.peak[i] = alpha; this.size[i] = size; this.life[i] = this.max[i] = life; this.floor[i] = floor;
    this.alive = Math.max(this.alive, 1);
  }

  _spray(w, dt) {
    if (!w.contact || !w.surface) return;
    const colours = COLOURS[w.surface.name]; if (!colours) return;
    const surfaceSpeed = w.omega * w.radius, spin = surfaceSpeed - w.vx;
    // only a tyre being driven faster than the ground throws material (a braked or locked wheel does not)
    if (Math.abs(surfaceSpeed) <= Math.abs(w.vx) || Math.abs(spin) < SPIN_MIN) return;
    const amount = Math.abs(spin) - SPIN_MIN, dir = Math.sign(spin);
    let owed = this.owed.get(w);
    if (!owed) this.owed.set(w, owed = { dust: 0, grit: 0 });
    owed.dust += Math.min(DUST.max, amount * DUST.perSpin) * dt;
    owed.grit += Math.min(GRIT.max, amount * GRIT.perSpin) * dt;
    const p = w.contactPoint, f = w.long, side = w.lat, throwSpeed = Math.min(11, 1.5 + amount * 0.6);
    const emit = (soft) => {
      const c = colours[(Math.random() * colours.length) | 0];
      const across = (Math.random() - 0.5) * w.wcfg.width, back = w.radius * (0.35 + Math.random() * 0.5);
      // leaves the back of the tyre: rearwards and up relative to the car, fanning out, kept low
      const out = throwSpeed * (0.45 + Math.random() * 0.55) * (soft ? 0.7 : 1);
      const up = 0.4 + throwSpeed * (soft ? 0.04 + Math.random() * 0.1 : 0.1 + Math.random() * 0.22);
      const fan = (Math.random() - 0.5) * (0.6 + throwSpeed * 0.22);
      const along = w.vx * 0.5 - dir * out, slide = w.vy * 0.4 + fan;
      const jitter = Math.random() * dt;                           // spread births across the frame so it doesn't pulse
      const vx = f.x * along + side.x * slide, vz = f.z * along + side.z * slide;
      this._add(p.x - f.x * dir * back + side.x * across + vx * jitter, p.y + 0.08 + Math.random() * w.radius * 0.5, p.z - f.z * dir * back + side.z * across + vz * jitter,
        vx, up, vz, c, soft,
        soft ? 0.25 + Math.random() * 0.2 : 0.03 + Math.random() * Math.random() * 0.06,
        soft ? 0.5 + Math.random() * 0.5 : 0.45 + Math.random() * 0.5,
        p.y - 0.05, soft ? 0.3 : 0.85);
    };
    for (; owed.dust >= 1; owed.dust--) emit(true);
    for (; owed.grit >= 1; owed.grit--) emit(false);
  }

  /** cars: [{ vehicle }] — only buggies throw a roost */
  update(dt, cars) {
    this.material.uniforms.scale.value = innerHeight * Math.min(devicePixelRatio, 2) * 0.85;
    if (dt <= 0) return;
    for (const { vehicle } of cars) if (vehicle.config.style === 'buggy') for (const w of vehicle.wheels) if (w.axle === 'rear') this._spray(w, dt);
    this.points.visible = this.alive > 0;                        // nothing in the air: nothing to draw
    if (!this.alive) return;
    const P = this.pos, V = this.vel, C = this.col, L = this.life, hang = Math.exp(-dt * 2.4), fly = Math.exp(-dt * 0.9);
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (L[i] <= 0) continue;
      const k = i * 3, soft = this.soft[i] > 0.5, drag = soft ? hang : fly;
      L[i] -= dt;
      V[k] *= drag; V[k + 2] *= drag; V[k + 1] = V[k + 1] * drag - (soft ? 1.2 : 9.81) * dt;
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      if (soft) {                                                 // the cloud swells and thins: in fast, out slowly
        this.size[i] += dt * 1.3;
        const t = Math.max(0, L[i] / this.max[i]);
        C[i * 4 + 3] = this.peak[i] * t * Math.min(1, (1 - t) * 6);
      }
      if (L[i] <= 0 || (!soft && V[k + 1] < 0 && P[k + 1] < this.floor[i])) { L[i] = 0; C[i * 4 + 3] = 0; }
      else alive++;
    }
    this.alive = alive;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.soft.needsUpdate = true;
  }
}
