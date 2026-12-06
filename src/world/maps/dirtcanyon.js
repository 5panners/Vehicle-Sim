// Dirt Canyon Run: a 2.4 km off-road circuit down a winding canyon with sheer red walls, snowy ledges and a frozen lake.
// Long straights carry high-speed table-top jumps and the main one clears the road that comes back underneath it.
// The floor is dirt with patches of snow and glassy ice; corners are banked with a berm. No scenery beyond markers.
import { smoothstep, clamp } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';

const WIDTH = 11, BANK = 15, SIZE = 720, HALF = SIZE / 2;

// [x, z] points the lap passes through, starting just before the first long straight
const CONTROL = [
  [-198.3, 11.2], [-142.8, -17.8], [-2.3, -15.6], [62.3, -10.3], [152, -4], [212.5, 1.6],
  [285.8, 17.5], [276.9, 107.7], [238.9, 139.5], [185.8, 154.7], [123.2, 139.6], [85, 190],
  [60.6, 234], [4.3, 235.4], [-7.4, 201.3], [11.3, 109.8], [21.6, 41.1], [26.4, -37.7],
  [34.2, -111.9], [51.3, -163.8], [84.8, -236], [33.9, -294.4], [-18.3, -271.9], [-85, -215],
  [-172.5, -236.1], [-205.6, -236.1], [-265, -192.9], [-271.7, -113.7], [-248.9, -75.9], [-283.7, -4.8],
  [-283.9, 29.9], [-264.7, 71.2], [-270.7, 111.7], [-227.6, 145.6], [-182.6, 111.9], [-199, 54.3],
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

// ---- the canyon: its width along the lap, the frozen lake and the stretches of snow and ice (metres from the first point)
const sm = (a, b, s) => smoothstep(a, b, s);
const LAKE = [1700, 1880];
const lakeAt = (s) => sm(LAKE[0] - 30, LAKE[0] + 30, s) * sm(LAKE[1] + 30, LAKE[1] - 30, s);       // 0..1, the basin of the lake
const gorgeAt = (s) => sm(430, 470, s) * sm(670, 630, s);                                          // a narrow stretch
const halfWidth = (s) => 28 - 5 * gorgeAt(s) + 24 * lakeAt(s);                                      // canyon floor, centre to foot of the wall
const ICE = [LAKE, [1254, 1290]];
const flatAt = (s) => sm(LAKE[0] - 90, LAKE[0], s) * sm(LAKE[1] + 90, LAKE[1], s);                  // the floor eases flat over the approach to the lake
const SNOW = [[880, 1010]];
const inAny = (list, s) => list.some(([a, b]) => s > a && s < b);

// the landform of the floor: gentle swells, flat across the lake
const swell = (x, z) => fbm(x * 0.006 + 3, z * 0.006 - 5, 2) * 4.5;
const floorAt = (x, z, lake) => swell(x, z) * (1 - 0.92 * lake);

const LINE = centreline(CONTROL, 6), LAP = LINE.length, COUNT = LINE.points.length;
const LINE_AT = 25, START = (LINE_AT * LAP) / COUNT;                 // the start line sits on the first long straight
const CROSS = 232;                                                    // where the jump straight passes over the other road
const JUMPS = [
  { from: 300, up: 14, top: 6, down: 38, height: 2.4 },               // table-tops on the straights
  { from: 380, up: 7, top: 4, down: 10, height: 0.8 },
  { from: 1074, up: 14, top: 6, down: 38, height: 2.6 },
  { from: 1226, up: 7, top: 4, down: 10, height: 0.8 },
];
const lapDistance = (i, t, x, z, count) => (((i + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / count + START + LAP) % LAP;

// distance from the canyon floor's edge, and how much of a lake the nearest part of the lap is, on a 1 m grid
let FIELD = null;
function field() {
  if (FIELD) return FIELD;
  const g = new Float32Array(SIZE * SIZE).fill(40), lake = new Float32Array(SIZE * SIZE);
  const P = LINE.points, n = P.length;
  for (let i = 0; i < n * 3; i++) {
    const a = P[(i / 3 | 0) % n], b = P[((i / 3 | 0) + 1) % n], f = (i % 3) / 3;
    const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, s = (i * LAP) / (n * 3) , hw = halfWidth(s), lk = flatAt(s), R = hw + 24;
    const i0 = Math.max(0, Math.floor(x + HALF - R)), i1 = Math.min(SIZE - 1, Math.ceil(x + HALF + R)), j0 = Math.max(0, Math.floor(z + HALF - R)), j1 = Math.min(SIZE - 1, Math.ceil(z + HALF + R));
    for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
      const d = Math.hypot(ii - HALF - x, j - HALF - z) - hw, k = j * SIZE + ii;
      if (d < g[k]) { g[k] = d; lake[k] = lk; }
    }
  }
  return (FIELD = { g, lake });
}
function sample(arr, x, z) {
  const fx = clamp(x + HALF, 0, SIZE - 1.001), fz = clamp(z + HALF, 0, SIZE - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * SIZE + i;
  return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + SIZE] * (1 - u) + arr[k + SIZE + 1] * u) * v;
}
/** height of the canyon wall above the floor at g metres from the floor's edge: sheer face, snowy ledge, sheer face, ledge, sheer face */
const wall = (g) => 12 * sm(0, 2.6, g) + 13 * sm(9, 11.5, g) + 19 * sm(19, 21.5, g);

const TRACK = [...LINE.points.slice(LINE_AT), ...LINE.points.slice(0, LINE_AT)].map(([x, z], i) => {
  const s = ((i * LAP) / COUNT + START) % LAP;
  return [x, z, floorAt(x, z, flatAt(s)), BANK];
});

/** extra height of the racing surface at s metres */
function features(s) {
  let h = 0;
  const u = s - CROSS;                                                // a ramp up to a lip, the other road at ground level in the gap, then a landing hill
  if (u > -24.5 && u <= -10.5) h += 2.2 * Math.pow((u + 24.5) / 14, 1.5);
  else if (u > -10.5 && u < -6.5) h += 2.2 * smoothstep(-6.5, -10.5, u);
  else if (u > 6.5 && u <= 13) h += 1.6 * smoothstep(6.5, 13, u);
  else if (u > 13 && u <= 17) h += 1.6;
  else if (u > 17 && u < 50) h += 1.6 * smoothstep(50, 17, u);
  for (const j of JUMPS) {
    const v = s - j.from;
    if (v > 0 && v < j.up + j.top + j.down) h += v < j.up ? j.height * Math.pow(v / j.up, 1.5) : v < j.up + j.top ? j.height : j.height * smoothstep(1, 0, (v - j.up - j.top) / j.down);
  }
  return h;
}

export default {
  id: 'dirtcanyon',
  name: 'Dirt Canyon Run (off-road)',
  length: Math.round(LAP),
  size: SIZE,
  meshStep: 1,
  trackWidth: WIDTH,
  botMargin: 1.4,
  surfaceAwareBots: true,        // practice bots slow down for the loose ground
  kerbs: 'corners',
  kerbCurvature: 10,             // no kerbs
  bankFade: [0.008, 0.03],
  bankReach: [1.5, 5],           // the tilt stops just past the inside edge (no trench) and carries on under the berm outside
  runoff: 0,
  blend: 10,
  scenery: 'dunes',
  trackPoints: TRACK,
  noRibbon: () => true,          // no tarmac ribbon: the ground itself is the track
  sky: { top: 0x6f93bd, bottom: 0xdce6ee, fog: 0xc9d6e2, sun: 1.7, hemi: 0.95, fogNear: 220, fogFar: 950 },

  terrain(x, z) {
    const F = field(), g = sample(F.g, x, z), lake = sample(F.lake, x, z);
    const rough = fbm(x * 0.09, z * 0.09, 2) * 1.7 * sm(0.5, 3, g);
    return floorAt(x, z, lake) + wall(g) + rough + fbm(x * 0.02, z * 0.02, 2) * 0.4;
  },
  paint(x, z) {
    const F = field(), g = sample(F.g, x, z), lake = sample(F.lake, x, z);
    if (g > 0.4) return SURF.Snow;                                               // the ledges and the top
    if (lake > 0.95 && g < -1) return SURF.Ice;
    return fbm(x * 0.03 + 9, z * 0.03, 2) > 0.62 ? SURF.Snow : SURF.Dirt;
  },

  adjust(x, z, out, world, near) {
    if (near.idx < 0) return;
    const T = world.track, t = T[near.idx], hw = t.w / 2, d = near.d;
    if (d > hw + 6) return;
    const s = lapDistance(near.idx, t, x, z, T.length);
    if (d <= hw + 1) out.surf = inAny(ICE, s) ? SURF.Ice : inAny(SNOW, s) ? SURF.Snow : SURF.Dirt;
    out.h += features(s) * smoothstep(hw + 2.5, hw - 0.5, d);
    // berm round the outside of the corners
    const turn = clamp((Math.abs(t.curv) - 0.008) / 0.016, 0, 1);
    if (turn > 0 && near.lat * t.curv < 0) out.h += 1.6 * turn * smoothstep(hw - 1.6, hw + 1.4, d) * smoothstep(hw + 6, hw + 2, d);
  },

  // red rock walls banded by height, snow on the ledges and the top, pale ice on the lake, dirt tracks, orange take-off lips
  colorAt(x, z, sid, y, world) {
    const F = field(), g = sample(F.g, x, z), lake = sample(F.lake, x, z), up = y - floorAt(x, z, lake);
    const slope = Math.hypot(world.heightAtGrid(x + 1, z) - world.heightAtGrid(x - 1, z), world.heightAtGrid(x, z + 1) - world.heightAtGrid(x, z - 1)) / 2;
    const n = fbm(x * 0.3, z * 0.3, 2);
    if (up > 1.5 && slope > 1.3) {                                                // sheer rock
      const band = 0.8 + 0.22 * Math.sin(y * 1.9 + n * 5) + 0.18 * (fbm(x * 0.15 + z * 0.15, y * 0.8, 2) - 0.5);
      return [0.36 * band, 0.2 * band, 0.14 * band];
    }
    if (up > 1.5) { const v = 0.93 - 0.08 * n; return [v, v + 0.02, v + 0.06]; }  // snow on ledges and the plateau
    if (sid === SURF.Ice) { const v = 0.82 + 0.18 * n; return [0.46 * v, 0.68 * v, 0.86 * v]; }
    if (sid === SURF.Snow) { const v = 0.9 - 0.1 * n; return [v, v + 0.02, v + 0.05]; }
    const i = world.trackInfo(x, z), t = i.index >= 0 ? world.track[i.index] : null, onTrack = t && i.dist <= t.w / 2 + 0.5;
    let c = onTrack ? [0.34, 0.24, 0.15] : [0.27, 0.2, 0.14], v = 0.9 + 0.2 * n;
    if (t && i.dist <= t.w / 2 + 1.2) {
      const s = lapDistance(i.index, t, x, z, world.track.length);
      if (onTrack) {
        const h = clamp(features(s), 0, 1.4), steep = Math.abs(features(s + 1) - features(s - 1)) / 2;
        v *= (1 + h * (h < 0.4 ? 0.7 : 0.25)) * (1 - clamp(steep * 1.6, 0, 0.35));
        if (Math.abs(s - (CROSS - 11.5)) < 1.3 || JUMPS.some((j) => Math.abs(s - (j.from + j.up)) < 1.3)) { c = [0.85, 0.28, 0.02]; v = 1; }
      }
    }
    return [c[0] * v, c[1] * v, c[2] * v];
  },

  spawns(world) {
    const N = world.track.length, at = (m) => { const t = world.track[((Math.round(m) % N) + N) % N]; return { x: t.x, z: t.z, yaw: Math.atan2(t.tx, t.tz) }; };
    return { 'Grid (start/finish)': at(N - 10), 'Frozen lake': at(((1800 - START + LAP) % LAP) * N / LAP) };
  },
};
