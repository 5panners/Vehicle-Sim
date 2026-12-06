// Cross Canyon: a 1.25 km off-road circuit for the buggy. The main straight jumps clean over the road that comes back
// underneath it, banked and bermed turns run through dirt and sand, and a tight tarmac section drops into a valley
// (24 m deep). No scenery beyond markers.
import { smoothstep, clamp } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';

const WIDTH = 11, BANK_DIRT = 15, BANK_TARMAC = 4;

// [x, z] points the lap passes through, starting at the beginning of the main straight
const CONTROL = [
  [-84.7, 21.4], [-29.0, 16.6], [19.6, 12.4], [79.7, 7.2], [107.1, 4.8], [112.1, 1.1], [115.6, -26.7],
  [97.2, -41.3], [89.8, -46.4], [72.4, -53.5], [69.6, -54.0], [38.6, -38.8], [22.4, -20.4], [20.3, -0.8],
  [19.8, 18.9], [23.5, 57.5], [28.1, 68.4], [45.1, 84.7], [73.7, 84.7], [108.8, 87.9], [112.8, 99.6],
  [103.6, 109.9], [79.3, 112.6], [41.3, 113.2], [16.2, 109.9], [4.9, 97.0], [-7.0, 78.4], [-15.5, 71.2],
  [-32.6, 76.1], [-37.4, 100.5], [-43.8, 120.1], [-61.4, 127.0], [-70.0, 119.7], [-71.3, 100.6], [-83.0, 87.9],
  [-98.6, 90.6], [-108.6, 104.4], [-125.7, 103.7], [-140.1, 83.4], [-148.9, 59.9], [-165.0, 29.9], [-162.3, -18.7],
  [-159.0, -50.3], [-137.9, -59.4], [-111.3, -52.9], [-100.7, -47.7], [-86.2, -43.4], [-71.9, -25.7], [-77.1, -14.8],
  [-98.7, -12.6], [-120.7, -5.2], [-121.3, 9.2],
];

/** a smooth closed (centripetal Catmull-Rom) line through the points, resampled evenly */
function centreline(P, spacing) {
  const n = P.length, dense = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((d) => P[(i + d + n) % n]);
    const knot = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-4;
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
    for (let s = 0; s < 40; s++) {
      const u = t1 + ((t2 - t1) * s) / 40, mix = (a, b, ta, tb) => a.map((v, k) => (v * (tb - u) + b[k] * (u - ta)) / (tb - ta));
      const a1 = mix(p0, p1, 0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
      dense.push(mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2));
    }
  }
  const at = [0];
  for (let i = 1; i <= dense.length; i++) { const a = dense[i - 1], b = dense[i % dense.length]; at.push(at[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const length = at[at.length - 1], count = Math.round(length / spacing), points = [];
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i * length) / count;
    while (at[j + 1] < s) j++;
    const f = (s - at[j]) / (at[j + 1] - at[j]), a = dense[j], b = dense[(j + 1) % dense.length];
    points.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { points, length };
}

// the landform: a valley at the west end of the tarmac, flat where the straight and crossover are
const HILLS = [
  { x: -109, z: 124, rx: 141, rz: 116, h: -24 },
];
function landform(x, z) {
  let h = 0;
  for (const m of HILLS) { const r = Math.hypot((x - m.x) / m.rx, (z - m.z) / m.rz); if (r < 1) h += m.h * 0.5 * (1 + Math.cos(Math.PI * r)); }
  return h;
}

const LINE = centreline(CONTROL, 6), LAP = LINE.length;
/** metres along the lap from the first control point to the point of the line nearest [x, z] */
function along([x, z]) {
  let best = 0, d = 1e9;
  LINE.points.forEach(([px, pz], i) => { const e = Math.hypot(px - x, pz - z); if (e < d) { d = e; best = i; } });
  return (best * LAP) / LINE.points.length;
}

// every distance below is measured from the first control point; the start line sits a little further on
const LINE_AT = 3, START = (LINE_AT * LAP) / LINE.points.length;
const TARMAC = [along(CONTROL[17]), along(CONTROL[38])];
const SAND = [214, 340];
const CROSS = 104;                                          // where the main straight passes over the other road
const SMALL = { from: 296, up: 7, top: 4, down: 10, height: 0.8 };
const WHOOPS = { from: 940, count: 4, wave: 10, height: 0.42 };

const onTarmac = (s) => s > TARMAC[0] && s < TARMAC[1];
const onSand = (s) => s > SAND[0] && s < SAND[1];
const lapDistance = (i, t, x, z, count) => (((i + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / count + START + LAP) % LAP;

const TRACK = [...LINE.points.slice(LINE_AT), ...LINE.points.slice(0, LINE_AT)].map(([x, z], i) =>
  [x, z, landform(x, z), onTarmac(((i * LAP) / LINE.points.length + START) % LAP) ? BANK_TARMAC : BANK_DIRT]);

/** extra height of the racing surface at s metres */
function features(s) {
  let h = 0;
  // the crossover: a ramp up to a lip, the other road at ground level in the gap, then a landing hill
  const u = s - CROSS;
  if (u > -24.5 && u <= -10.5) h += 2.2 * Math.pow((u + 24.5) / 14, 1.5);
  else if (u > -10.5 && u < -6.5) h += 2.2 * smoothstep(-6.5, -10.5, u);
  else if (u > 6.5 && u <= 13) h += 1.6 * smoothstep(6.5, 13, u);
  else if (u > 13 && u <= 17) h += 1.6;
  else if (u > 17 && u < 50) h += 1.6 * smoothstep(50, 17, u);
  const j = SMALL, v = s - j.from;
  if (v > 0 && v < j.up + j.top + j.down) h += v < j.up ? j.height * Math.pow(v / j.up, 1.5) : v < j.up + j.top ? j.height : j.height * smoothstep(1, 0, (v - j.up - j.top) / j.down);
  const w = s - WHOOPS.from;
  if (w > 0 && w < WHOOPS.count * WHOOPS.wave) h += WHOOPS.height * 0.5 * (1 - Math.cos((w / WHOOPS.wave) * Math.PI * 2));
  return h;
}

export default {
  id: 'canyon',
  name: 'Cross Canyon (off-road)',
  length: Math.round(LAP),
  size: 560,                     // big enough that the hill and valley die away before the edge
  meshStep: 1,
  trackWidth: WIDTH,
  botMargin: 1.4,
  surfaceAwareBots: true,        // practice bots slow down for the loose ground
  kerbs: 'corners',
  kerbCurvature: 10,             // no kerb geometry: they are painted on the tarmac below
  bankFade: [0.008, 0.03],
  bankReach: [1.5, 5],           // the tilt stops just past the inside edge (no trench) and carries on under the berm outside
  runoff: 0,
  blend: 11,
  scenery: 'dunes',
  trackPoints: TRACK,
  noRibbon: () => true,
  sky: { top: 0x4a86c8, bottom: 0xd9e6ee, fog: 0xd9e2e4, sun: 2.0, hemi: 0.85, fogNear: 250, fogFar: 1100 },

  terrain(x, z) { return landform(x, z) + fbm(x * 0.02, z * 0.02, 2) * 0.5; },
  paint() { return SURF.Grass; },

  adjust(x, z, out, world, near) {
    if (near.idx < 0) return;
    const T = world.track, t = T[near.idx], hw = t.w / 2, d = near.d;
    if (d > hw + 6) return;
    const s = lapDistance(near.idx, t, x, z, T.length);
    out.surf = d <= hw + 1 && onTarmac(s) ? SURF.Asphalt : d <= hw + 1 && onSand(s) ? SURF.Sand : SURF.Grass;
    out.h += features(s) * smoothstep(hw + 2.5, hw - 0.5, d);
    // berm round the outside of the loose-surface corners
    const turn = clamp((Math.abs(t.curv) - 0.008) / 0.016, 0, 1);
    if (turn > 0 && !onTarmac(s) && near.lat * t.curv < 0) out.h += 1.6 * turn * smoothstep(hw - 1.6, hw + 1.4, d) * smoothstep(hw + 6, hw + 2, d);
  },

  // slopes facing away are darker and crests lighter; orange take-off lips; red and white kerbs on the tarmac bends
  colorAt(x, z, sid, y, world) {
    const i = world.trackInfo(x, z), t = i.index >= 0 ? world.track[i.index] : null, onTrack = t && i.dist <= t.w / 2 + 0.5;
    let c = sid === SURF.Asphalt ? [0.07, 0.075, 0.085] : sid === SURF.Sand ? [0.60, 0.44, 0.23] : onTrack ? [0.27, 0.21, 0.09] : [0.13, 0.26, 0.07];
    const rise = (landform(x - 1, z - 1) - landform(x + 1, z + 1)) / 2.8;                       // the hill and valley themselves
    const slope = (world.heightAtGrid(x - 1, z - 1) - world.heightAtGrid(x + 1, z + 1)) / 2.8 - rise;
    let v = 1 + clamp(slope * 2.2, -0.4, 0.45) + clamp(rise * 0.9, -0.25, 0.25);
    if (t && i.dist <= t.w / 2 + 1.2) {
      const s = lapDistance(i.index, t, x, z, world.track.length);
      if (onTarmac(s)) {
        if (Math.abs(t.curv) > 0.03 && i.dist > t.w / 2 - 1) { c = Math.floor(s / 3) % 2 ? [0.65, 0.65, 0.65] : [0.5, 0.02, 0.02]; v = 1; }
      } else if (onTrack) {
        const h = clamp(features(s), 0, 1.4), steep = Math.abs(features(s + 1) - features(s - 1)) / 2;
        v *= (1 + h * (h < 0.4 ? 0.9 : 0.3)) * (1 - clamp(steep * 1.6, 0, 0.35));
        if (Math.abs(s - (CROSS - 11.5)) < 1.3 || Math.abs(s - (SMALL.from + SMALL.up)) < 1.3) { c = [0.85, 0.28, 0.02]; v = 1; }
      }
    }
    return [c[0] * v, c[1] * v, c[2] * v];
  },

  spawns(world) {
    const N = world.track.length, at = (n) => { const t = world.track[((Math.round(n) % N) + N) % N]; return { x: t.x, z: t.z, yaw: Math.atan2(t.tx, t.tz) }; };
    return { 'Grid (start/finish)': at(N - 10), 'Foot of the tarmac hill': at(((TARMAC[0] - START - 15) * N) / LAP) };
  },
};
