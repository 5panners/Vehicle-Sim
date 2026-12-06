// Big Cross: a 825 m off-road circuit for the buggy, a figure-of-eight with a flat crossing and a run of esses along
// the top, on sand and worn grass. Corners are banked with a raised berm round the outside. A big table-top jump on the
// main straight, a smaller jump and whoops, washboard bumps before the crossing. No scenery beyond markers.
import { smoothstep, clamp } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';

const BANK = 15, WIDTH = 11;

// [x, z] points the lap passes through, starting near the beginning of the main straight
const CONTROL = [
  [-66.3, 69.4], [0.1, 69.4], [62, 69.4], [77.8, 49.6], [80.7, 33.4], [74.3, 20.1], [39.5, 2.5],
  [0.5, -16.6], [-38.6, -30.9], [-70.8, -45.7], [-80.7, -63.8], [-79.6, -79], [-62, -90.5], [-27.2, -77.7],
  [0.7, -78.9], [31.7, -70.7], [58.3, -82.7], [78.7, -78.7], [85.8, -55.5], [75.3, -41.8], [37.2, -37.4],
  [-0.3, -14.9], [-33.1, 4.7], [-72.1, 23.2], [-88.7, 47.3], [-81.1, 65],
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

const LINE = centreline(CONTROL, 6), LAP = LINE.length;
// the start line sits 24 m along from the first point, which leaves the race grid room on the straight
const LINE_AT = 4;
const TRACK = [...LINE.points.slice(LINE_AT), ...LINE.points.slice(0, LINE_AT)].map(([x, z]) => [x, z, 0, BANK]);

// stretches of the lap, in metres from the start line
const SAND = [262, 590];
const WHOOPS = { from: 684, count: 4, wave: 10, height: 0.42 };
const JUMPS = [
  { from: 28, up: 14, top: 6, down: 38, height: 2.2 },     // the big table-top on the main straight
  { from: 268, up: 7, top: 4, down: 10, height: 0.8 },     // small one before the sand
];
const WASHBOARD = { from: 168, count: 7, wave: 4.5, height: 0.13 };

/** extra height of the racing surface at s metres from the start line */
function features(s) {
  let h = 0;
  for (const w of [WHOOPS, WASHBOARD]) { const u = s - w.from; if (u > 0 && u < w.count * w.wave) h += w.height * 0.5 * (1 - Math.cos((u / w.wave) * Math.PI * 2)); }
  for (const j of JUMPS) {
    const u = s - j.from;
    if (u <= 0 || u >= j.up + j.top + j.down) continue;
    if (u < j.up) h += j.height * Math.pow(u / j.up, 1.5);                       // curved take-off ramp
    else if (u < j.up + j.top) h += j.height;                                    // flat top: falling short is safe
    else h += j.height * smoothstep(1, 0, (u - j.up - j.top) / j.down);          // landing slope
  }
  return h;
}

const onSand = (s) => s > SAND[0] && s < SAND[1];

export default {
  id: 'bigcross',
  name: 'Big Cross (off-road)',
  length: Math.round(LAP),
  size: 340,
  meshStep: 1,
  trackWidth: WIDTH,
  botMargin: 1.4,
  surfaceAwareBots: true,        // practice bots slow down for the loose ground
  kerbs: 'corners',
  kerbCurvature: 10,             // no kerbs
  bankFade: [0.008, 0.03],
  bankReach: [1.5, 5],           // the tilt stops just past the inside edge (no trench) and carries on under the berm outside
  runoff: 0,
  blend: 11,
  scenery: 'dunes',
  trackPoints: TRACK,
  noRibbon: () => true,          // no tarmac ribbon: the ground itself is the track
  sky: { top: 0x4a86c8, bottom: 0xd9e6ee, fog: 0xd9e2e4, sun: 2.0, hemi: 0.85, fogNear: 200, fogFar: 900 },

  terrain(x, z) { return fbm(x * 0.02, z * 0.02, 2) * 0.5; },
  paint() { return SURF.Grass; },

  adjust(x, z, out, world, near) {
    if (near.idx < 0) return;
    const T = world.track, t = T[near.idx], hw = t.w / 2, d = near.d;
    if (d > hw + 6) return;
    const s = (((near.idx + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / T.length + LAP) % LAP;
    out.surf = d <= hw + 1 && onSand(s) ? SURF.Sand : SURF.Grass;
    out.h += features(s) * smoothstep(hw + 2.5, hw - 0.5, d);
    // berm: a bank of earth round the outside of each loop, rideable from just inside the edge
    const turn = clamp((Math.abs(t.curv) - 0.008) / 0.016, 0, 1);
    if (turn > 0 && near.lat * t.curv < 0) out.h += 1.6 * turn * smoothstep(hw - 1.6, hw + 1.4, d) * smoothstep(hw + 6, hw + 2, d);
  },

  // painted into the ground so the shapes read from the driver's seat: slopes facing away are darker, crests lighter,
  // and each jump has an orange stripe on its take-off lip
  colorAt(x, z, sid, y, world) {
    const i = world.trackInfo(x, z), t = i.index >= 0 ? world.track[i.index] : null, onTrack = t && i.dist <= t.w / 2 + 0.5;
    let c = sid === SURF.Sand ? [0.60, 0.44, 0.23] : onTrack ? [0.27, 0.21, 0.09] : [0.13, 0.26, 0.07];
    const slope = (world.heightAtGrid(x - 1, z - 1) - world.heightAtGrid(x + 1, z + 1)) / 2.8;
    let v = 1 + clamp(slope * 2.2, -0.4, 0.45);
    if (onTrack) {
      const s = (((i.index + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / world.track.length + LAP) % LAP;
      const h = clamp(features(s), 0, 1.4), steep = Math.abs(features(s + 1) - features(s - 1)) / 2;
      v *= (1 + h * (h < 0.4 ? 0.9 : 0.3)) * (1 - clamp(steep * 1.6, 0, 0.35)) * (h > 0.01 || steep > 0.01 ? 0.92 : 1);   // dark faces, pale crests
      if (JUMPS.some((j) => Math.abs(s - (j.from + j.up)) < 1.3)) { c = [0.85, 0.28, 0.02]; v = 1; }
    } else v *= 1 + clamp(y - 0.5, 0, 1.5) * 0.25;
    return [c[0] * v, c[1] * v, c[2] * v];
  },

  spawns(world) {
    const on = (back) => { const t = world.track[(world.track.length - back) % world.track.length]; return { x: t.x, z: t.z, yaw: Math.atan2(t.tx, t.tz) }; };
    return { 'Grid (start/finish)': on(10), 'Before the whoops': on(world.track.length - Math.round((WHOOPS.from - 20) * world.track.length / LAP)) };
  },
};
