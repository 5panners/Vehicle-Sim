// Rocky Mountain Climb: a 3.6 km point-to-point hill-climb stage that gains 360 m, from conifer forest up through
// canyon passes and over mountain streams to the snow line. Dirt road, hairpins, big static boulders to steer round.
// Timed from the start line to the summit, then you are put back at the bottom for another run.
import { smoothstep, clamp } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';

const SIZE = 1100, HALF = SIZE / 2, CLIMB = 364, BANK = 9;

// [x, z] points the stage passes through, from the foot of the mountain (-x) to the summit (+x)
const CONTROL = [
  [-450, -150], [-410, -150], [-366.7, -149.9], [-351.1, -79.5], [-418.4, 8.2], [-394.1, 74.7],
  [-372.6, 140.4], [-336.7, 194.2], [-296.1, 170.2], [-321.7, 69.5], [-332.4, -6.2], [-308.6, -77.9],
  [-310.9, -163.3], [-292.9, -203.9], [-240.7, -182.8], [-265.8, -78.4], [-264.4, 0.6], [-244.7, 75.9],
  [-254.9, 170.6], [-224.1, 207.6], [-169.6, 171.7], [-204.6, 73], [-187.3, 3], [-179.4, -68.1],
  [-201.5, -156.4], [-161.3, -180.1], [-135.1, -148], [-138, -74.7], [-116.7, 0.9], [-140.5, 67.7],
  [-125.2, 170.4], [-80.6, 209.7], [-51.9, 166.5], [-64.6, 67.2], [-58.6, -4.8], [-86.9, -71.3],
  [-74.3, -166.4], [-36.7, -175.9], [2.5, -150.5], [8.7, -74.6], [-14.5, -0.8], [-20.7, 73.7],
  [1.5, 138.4], [21.8, 194.9], [79.8, 177.5], [61.5, 73.7], [37.3, -1], [56.2, -72.4],
  [66.7, -141.7], [93.6, -186.2], [134.3, -162.6], [101.8, -71.5], [103.5, 3.9], [122.7, 78.9],
  [124.4, 150.8], [159.7, 198.3], [206.9, 161.6], [162.5, 74.1], [180.9, 1.7], [187, -71.8],
  [173.9, -148.1], [214.9, -197], [256.4, -158.2], [225.8, -92.2], [258.8, 0.9], [236.2, 66.7],
  [248.5, 158.1], [274.9, 178.9], [304.6, 141.1], [302.1, 73.6], [316.4, 1], [288.6, -64.9],
  [296.6, -133.7], [335.7, -186.8], [427, -178.8], [398.8, -69.6], [372.4, 2.4], [346.8, 67.6],
  [382.7, 143.6], [446, 120],
];

/** the same uniform Catmull-Rom the world builds its track with, sampled every `ds` metres */
function resample(P, ds) {
  const N = P.length, g = (i) => P[Math.min(N - 1, Math.max(0, i))], dense = [];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < N - 1; i++) for (let s = 0; s < 100; s++) { const t = s / 100; dense.push([0, 1].map((k) => cr(g(i - 1)[k], g(i)[k], g(i + 1)[k], g(i + 2)[k], t))); }
  dense.push(P[N - 1]);
  // evenly spaced by distance along the curve
  const cum = [0]; for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const pts = []; let j = 0;
  for (let k = 0, n = Math.floor(cum[cum.length - 1] / ds); k <= n; k++) {
    const t = k * ds; while (cum[j + 1] < t) j++;
    const f = (t - cum[j]) / (cum[j + 1] - cum[j]);
    pts.push([dense[j][0] + (dense[j + 1][0] - dense[j][0]) * f, dense[j][1] + (dense[j + 1][1] - dense[j][1]) * f]);
  }
  return pts;
}
const ZSCALE = 0.86;
const DS = 4, PATH = (() => { const f = resample(CONTROL.map(([x, z]) => [x, z * ZSCALE]), DS); return f.slice(0, Math.floor(f.length * 0.7)); })(), NP = PATH.length, LEN = (NP - 1) * DS;
const CURV = PATH.map((_, i) => {
  const a = Math.max(0, i - 2), b = Math.min(NP - 1, i + 2), h = (k) => Math.atan2(PATH[Math.min(NP - 1, k + 1)][1] - PATH[Math.max(0, k - 1)][1], PATH[Math.min(NP - 1, k + 1)][0] - PATH[Math.max(0, k - 1)][0]);
  let d = h(b) - h(a); d = Math.atan2(Math.sin(d), Math.cos(d)); return d / ((b - a) * DS);
});
const sm = (a, b, s) => smoothstep(a, b, s);

// ---- the stage: where the canyon passes and the stream crossings are (metres from the start of the path)
const CANYONS = [[620, 900], [1850, 2150], [3050, 3320]];
const canyonAt = (s) => CANYONS.reduce((m, [a, b]) => Math.max(m, sm(a - 30, a + 20, s) * sm(b + 30, b - 20, s)), 0);
/** nearest quiet stretch of road to a target distance, for the places that need a straight (stream jumps) */
function straightNear(target) {
  let best = target, bd = 1e9;
  for (let i = 12; i < NP - 12; i++) {
    let q = 0; for (let k = -9; k <= 9; k++) q = Math.max(q, Math.abs(CURV[i + k]));
    const d = Math.abs(i * DS - target) + q * 4000; if (d < bd) { bd = d; best = i * DS; }
  }
  return best;
}
const STREAMS = [1180, 2400, 3050].map(straightNear);       // distances at which a mountain stream crosses the road
const streamNear = (s) => STREAMS.reduce((m, k) => Math.max(m, sm(60, 22, Math.abs(s - k))), 0);

// ---- elevation of the road: steady climb, easing in the hairpins and at the streams, normalised to CLIMB metres
const GRADE = PATH.map((_, i) => 1 - 0.5 * sm(1 / 50, 1 / 18, Math.abs(CURV[i])) - 0.45 * streamNear(i * DS) - 0.35 * sm(LEN - 700, LEN - 150, i * DS));
const ELEV = (() => { const c = [0]; for (let i = 1; i < NP; i++) c.push(c[i - 1] + GRADE[i]); return c.map((v) => (CLIMB * v) / c[NP - 1]); })();
const roadWidth = (i) => 11 + 2.5 * sm(1 / 50, 1 / 18, Math.abs(CURV[i])) - 1.2 * canyonAt(i * DS);
const TRACK = PATH.map(([x, z], i) => [x, z, ELEV[i], BANK, roadWidth(i)]);

// ---- spatial hash of the road samples (20 m cells) for nearest-road and blended-height queries
const HC = 20, hash = new Map();
PATH.forEach(([x, z], i) => { const k = Math.floor(x / HC) * 4096 + Math.floor(z / HC); (hash.get(k) || hash.set(k, []).get(k)).push(i); });
function nearest(x, z, R = 2) {
  let bi = -1, bd = 1e12; const cx = Math.floor(x / HC), cz = Math.floor(z / HC);
  for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const l = hash.get((cx + a) * 4096 + cz + b); if (!l) continue; for (const i of l) { const d = (PATH[i][0] - x) ** 2 + (PATH[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } } }
  return bi < 0 ? null : { i: bi, d: Math.sqrt(bd) };
}

// ---- the mountain: heights of the road blended into a smooth hillside, with the big background mountain farther out
const background = (x, z) => CLIMB * clamp((x + 430) / 860, 0, 1.08) + 380 * sm(170, 470, Math.abs(z)) * (0.5 + 0.5 * sm(-300, 300, x)) + 60 * sm(380, 540, Math.abs(x));
let IDW = null; const IC = 10, IN = SIZE / IC + 1;
function idwField() {
  if (IDW) return IDW;
  const F = new Float32Array(IN * IN), R = 150;
  for (let j = 0; j < IN; j++) for (let i = 0; i < IN; i++) {
    const x = i * IC - HALF, z = j * IC - HALF, cx = Math.floor(x / HC), cz = Math.floor(z / HC);
    let sw = 0, sy = 0;
    for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) { const l = hash.get((cx + a) * 4096 + cz + b); if (!l) continue;
      for (const k of l) { const d2 = (PATH[k][0] - x) ** 2 + (PATH[k][1] - z) ** 2; if (d2 > R * R) continue; const d = Math.sqrt(d2), w = Math.pow(d2 + 256, -1.5) * sm(R, R * 0.55, d); sw += w; sy += w * ELEV[k]; } }
    const w0 = Math.pow(170 * 170, -1.5);
    F[j * IN + i] = (sy + w0 * background(x, z)) / (sw + w0);
  }
  return (IDW = F);
}
function idw(x, z) {
  const F = idwField(), fx = clamp((x + HALF) / IC, 0, IN - 1.001), fz = clamp((z + HALF) / IC, 0, IN - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * IN + i;
  return (F[k] * (1 - u) + F[k + 1] * u) * (1 - v) + (F[k + IN] * (1 - u) + F[k + IN + 1] * u) * v;
}

// ---- stream gullies, running straight downhill (-x) across the road, and the jumps over them
const GULLY = STREAMS.map((s) => { const i = Math.round(s / DS); return { s, x: PATH[i][0], z: PATH[i][1] }; });
const gullyDepth = (x, z) => {
  let d = 0;
  for (const g of GULLY) { const ex = sm(36, 13, Math.abs(x - g.x)), lz = Math.abs(z - g.z) + 1.2 * fbm(x * 0.2, z * 0.2, 2); d = Math.max(d, 2.8 * ex * (1 - sm(1.8, 6, lz))); }
  return d;
};
/** the road dips across each stream: a ramp up to a lip, the gap, then flat ground */
function roadFeature(s) {
  let h = 0;
  for (const g of STREAMS) { const u = s - g;
    if (u > -17 && u <= -6) h += 0.95 * Math.pow((u + 17) / 11, 1.6);
    else if (u > -6 && u <= -4) h += 0.95 * sm(-4, -6, u);
    else if (u > 12 && u < 22) h += 0.0; }
  return h;
}

// ---- boulders: big static rocks that push the line from side to side (x, z, radius, height)
export const BOULDERS = (() => {
  const out = []; let seed = 77; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647; let side = 1;
  for (let s = 140; s < LEN - 120; s += 60 + rnd() * 55) {
    const i = Math.round(s / DS); let q = 0; for (let k = -5; k <= 5; k++) q = Math.max(q, Math.abs(CURV[Math.min(NP - 1, Math.max(0, i + k))]));
    if (q > 1 / 70 || streamNear(s) > 0.05) continue;
    const p = PATH[i], a = PATH[Math.max(0, i - 1)], b = PATH[Math.min(NP - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz), rx = -tz / l, rz = tx / l;
    const hw = roadWidth(i) / 2, R = 2.6 + rnd() * 1.0, lat = (Math.abs(CURV[i]) > 1 / 300 ? -Math.sign(CURV[i]) : side) * (hw + 0.5);       // on the outside of a bend, off the racing line
    out.push({ x: p[0] + rx * lat, z: p[1] + rz * lat, r: R, h: R * (1.0 + rnd() * 0.5), yaw: rnd() * 6.28, s });
    side = -side;
  }
  return out;
})();

// ---- terrain
function rockyTerrain(x, z, base) {
  const alt = clamp(base / CLIMB, 0, 1.2), amp = 2.5 + 9 * sm(0.18, 0.7, alt);
  const ridge = 1 - Math.abs(fbm(x * 0.022 + 7, z * 0.022 - 3, 3));
  return (ridge * ridge - 0.45) * amp * 2 + fbm(x * 0.11, z * 0.11, 2) * 1.6 * (0.4 + alt);
}
/** height of a canyon wall at g metres beyond the foot: sheer face, a snowy ledge, another face */
const wall = (g) => 14 * sm(0, 2.8, g) + 9 * sm(8, 11, g) + 11 * sm(17, 20.5, g);

export default {
  id: 'rockies',
  name: 'Rocky Mountain Climb (hill climb)',
  length: Math.round(LEN),
  size: SIZE,
  meshStep: 2,
  trackWidth: 11,
  botMargin: 1.5,
  openTrack: true,               // point to point: no lap, a timed stage from the start line to the summit
  stageStart: 24,
  surfaceAwareBots: true,
  kerbs: 'corners',
  kerbCurvature: 10,
  bankFade: [0.008, 0.03],
  bankReach: [1.5, 3],
  runoff: 0,
  blend: 9,
  scenery: 'rockies',
  gullies: GULLY,
  trackPoints: TRACK,
  noRibbon: () => true,
  sky: { top: 0x3f7fd0, bottom: 0xcfe0ee, fog: 0xbfd2e4, sun: 2.1, hemi: 0.9, fogNear: 260, fogFar: 1500 },
  mountain: { climb: CLIMB, background },

  terrain(x, z) {
    const raw = idw(x, z), away = sm(16, 46, nearest(x, z, 3)?.d ?? 99);
    // the hillside steps up in ledges: a steep rocky face, a flatter bench, the next face ...
    const tt = (raw + 7 * fbm(x * 0.011 + 2, z * 0.011, 2)) / 9, fl = Math.floor(tt), stair = (fl + sm(0.3, 0.72, tt - fl)) * 9 - 7 * fbm(x * 0.011 + 2, z * 0.011, 2);
    const base = raw + (stair - raw) * 0.45 * away;
    let h = base + rockyTerrain(x, z, base) * away;     // rough ground only once away from the road
    // canyon passes: sheer walls close beside the road
    const n = nearest(x, z, 2);
    if (n) { const c = canyonAt(n.i * DS); if (c > 0.01) { const g = n.d - (roadWidth(n.i) / 2 + 3.2); if (g > 0) h += c * (wall(g) + 1.6 * fbm(x * 0.1, z * 0.1, 2) * sm(0.5, 3, g)); } }
    return h - gullyDepth(x, z) * 0.0;
  },
  paint(x, z, h) {
    if (h > CLIMB * 0.62 + 40 * fbm(x * 0.02, z * 0.02, 2)) return SURF.Snow;
    return SURF.Grass;
  },

  adjust(x, z, out, world, near) {
    const gd = gullyDepth(x, z); if (gd > 0) out.h -= gd;
    if (near.idx < 0) return;
    const T = world.track, t = T[near.idx], hw = t.w / 2, d = near.d;
    if (d <= hw + 6) {
      const s = near.idx * (LEN / (T.length - 1));
      out.surf = out.h > CLIMB * 0.84 && fbm(x * 0.045, z * 0.045, 2) > 0.12 ? SURF.Snow : SURF.Dirt;
      if (d > hw + 1 && out.surf === SURF.Dirt) out.surf = SURF.Grass;
      out.h += roadFeature(s) * smoothstep(hw + 2.5, hw - 0.5, d);
      // a berm of loose rock round the outside of the corners
      const turn = clamp((Math.abs(t.curv) - 0.008) / 0.016, 0, 1);
      if (turn > 0 && near.lat * t.curv < 0) out.h += 1.2 * turn * smoothstep(hw - 1.6, hw + 1.4, d) * smoothstep(hw + 6, hw + 2, d);
    }
  },

  colorAt(x, z, sid, y, world) {
    const alt = clamp(y / CLIMB, 0, 1.1), n = fbm(x * 0.2, z * 0.2, 3), slope = Math.hypot(world.heightAtGrid(x + 1, z) - world.heightAtGrid(x - 1, z), world.heightAtGrid(x, z + 1) - world.heightAtGrid(x, z - 1)) / 2;
    const i = world.trackInfo(x, z), t = i.index >= 0 ? world.track[i.index] : null, onRoad = t && i.dist <= t.w / 2 + 0.6;
    const snowLine = 0.6 + 0.07 * fbm(x * 0.03, z * 0.03, 2);
    let c;
    if (onRoad) c = sid === SURF.Snow ? [0.86, 0.9, 0.95] : [0.36 + 0.06 * n, 0.27 + 0.05 * n, 0.19 + 0.04 * n];
    else {
      const rock = clamp((slope - 0.6) * 2.4, 0, 1);
      const strata = 0.72 + 0.34 * Math.sin(y * 0.55 + 3 * fbm(x * 0.03, z * 0.03, 2)) + 0.18 * Math.sin(y * 2.3 + n * 5), streak = 0.8 + 0.4 * fbm(x * 0.6 + z * 0.6, y * 0.12, 2), warm = clamp(0.5 + fbm(x * 0.02 + 5, z * 0.02, 2), 0, 1);
      const rockCol = [0.27 + 0.1 * warm, 0.21 + 0.05 * warm, 0.18 + 0.02 * warm].map((v) => v * strata * streak);
      const floor = alt < 0.5 ? [0.1 + 0.03 * n, 0.15 + 0.04 * n, 0.07] : [0.24, 0.22, 0.17];
      c = floor.map((v, k) => v * (1 - rock) + rockCol[k] * rock);
      const snow = clamp((alt - snowLine) * 9, 0, 1) * (1 - 0.7 * rock) + (alt > 0.35 ? 0.4 * clamp(0.7 - slope, 0, 1) * clamp((alt - 0.35) * 3, 0, 1) : 0);
      const v = 0.94 - 0.07 * n; c = c.map((q, k) => q * (1 - snow) + [v, v + 0.02, v + 0.06][k] * snow);
    }
    const sh = 1 + clamp(-slope * 0.0, 0, 0);
    return [c[0] * sh, c[1] * sh, c[2] * sh];
  },

  walls(world) {
    for (const b of BOULDERS) {
      const pts = []; for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI * 2; pts.push([b.x + Math.cos(a) * b.r * 0.9, b.z + Math.sin(a) * b.r * 0.9]); }
      world.addWall(pts, { height: b.h, thickness: 0.7, style: 'building' });
    }
  },

  spawns(world) {
    const N = world.track.length, at = (n) => { const t = world.track[clamp(Math.round(n), 0, N - 1)]; return { x: t.x, z: t.z, yaw: Math.atan2(t.tx, t.tz) }; };
    return { 'Start (foot of the mountain)': at(8), 'Canyon pass': at(N * 0.17), 'Halfway': at(N * 0.5), 'Below the summit': at(N * 0.9) };
  },
};
