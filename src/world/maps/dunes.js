// Dune Eight: a small figure-of-eight off-road test track for the buggy. One loop is sand, the other worn grass; both
// are banked with a raised berm round the outside. Whoops and a table-top jump on one crossing straight, a smaller jump
// after the start, washboard bumps through the grass loop. The two straights cross on the flat. No scenery beyond markers.
import { smoothstep, clamp } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';

const R = 34, D = 70;                                   // loop radius, loop centres at x = +-D
const A = Math.asin(R / D), L = Math.sqrt(D * D - R * R); // the straights leave the crossing at +-A and run L metres to each loop
const ARC = R * (Math.PI + 2 * A), LAP = 4 * L + 2 * ARC;
const BANK = 13, WIDTH = 11, START = 30;                // start line this far past the crossing

/** the centreline from the crossing: [x, z, bank] at s metres */
function at(s) {
  s = ((s % LAP) + LAP) % LAP;
  const c = Math.cos(A), n = Math.sin(A);
  const bank = (u, len) => BANK * smoothstep(-10, 16, u) * smoothstep(-10, 16, len - u);
  if (s < L) return [s * c, s * n, bank(s - L, ARC)];          // banking starts to build just before the loop
  s -= L;
  if (s < ARC) { const th = (Math.PI / 2 + A) - s / R; return [D + R * Math.cos(th), R * Math.sin(th), bank(s, ARC)]; }
  s -= ARC;
  if (s < 2 * L) { const u = L - s; return [u * c, -u * n, Math.max(bank(s + ARC, ARC), bank(s - 2 * L, ARC))]; }
  s -= 2 * L;
  if (s < ARC) { const th = (Math.PI / 2 - A) + s / R; return [-D + R * Math.cos(th), R * Math.sin(th), bank(s, ARC)]; }
  s -= ARC;
  return [-(L - s) * c, -(L - s) * n, bank(s + ARC, ARC)];
}

const COUNT = Math.round(LAP / 8);
const TRACK = Array.from({ length: COUNT }, (_, i) => { const [x, z, b] = at(START + (i * LAP) / COUNT); return [x, z, 0, b]; });

// stretches of the lap, in metres from the crossing
const SAND = [L - 20, L + ARC + L + 20];                // first loop and most of both approaches
const WHOOPS = { from: L + ARC + 8, count: 6, wave: 6.5, height: 0.34 };
const JUMPS = [
  { from: 2 * L + ARC + 16, up: 9, top: 7, down: 13, height: 1.35 },   // table-top after the crossing
  { from: START + 10, up: 7, top: 4, down: 10, height: 0.8 },          // small one after the start line
];
const WASHBOARD = { from: 3 * L + ARC + 55, count: 7, wave: 4.5, height: 0.13 };

/** extra height of the racing surface at s metres from the crossing */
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
  id: 'dunes',
  name: 'Dune Eight (off-road)',
  length: Math.round(LAP),
  size: 340,
  meshStep: 1,
  trackWidth: WIDTH,
  botMargin: 1.4,
  surfaceAwareBots: true,        // practice bots slow down for the loose ground
  kerbs: 'corners',
  kerbCurvature: 10,             // no kerbs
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
    const s = (START + ((near.idx + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / T.length + LAP) % LAP;
    out.surf = d <= hw + 1 && onSand(s) ? SURF.Sand : SURF.Grass;
    out.h += features(s) * smoothstep(hw + 2.5, hw - 0.5, d);
    // berm: a bank of earth round the outside of each loop, rideable from just inside the edge
    const turn = clamp((Math.abs(t.curv) - 0.008) / 0.016, 0, 1);
    if (turn > 0 && near.lat * t.curv < 0) out.h += 1.1 * turn * smoothstep(hw - 1.6, hw + 1.4, d) * smoothstep(hw + 6, hw + 2, d);
  },

  // painted into the ground so the shapes read from the driver's seat: slopes facing away are darker, crests lighter,
  // and each jump has an orange stripe on its take-off lip
  colorAt(x, z, sid, y, world) {
    const i = world.trackInfo(x, z), t = i.index >= 0 ? world.track[i.index] : null, onTrack = t && i.dist <= t.w / 2 + 0.5;
    let c = sid === SURF.Sand ? [0.60, 0.44, 0.23] : onTrack ? [0.27, 0.21, 0.09] : [0.13, 0.26, 0.07];
    const slope = (world.heightAtGrid(x - 1, z - 1) - world.heightAtGrid(x + 1, z + 1)) / 2.8;
    let v = 1 + clamp(slope * 2.2, -0.4, 0.45);
    if (onTrack) {
      const s = (START + ((i.index + (x - t.x) * t.tx + (z - t.z) * t.tz) * LAP) / world.track.length + LAP) % LAP;
      const h = clamp(features(s), 0, 1.4), steep = Math.abs(features(s + 1) - features(s - 1)) / 2;
      v *= (1 + h * (h < 0.4 ? 0.9 : 0.3)) * (1 - clamp(steep * 1.6, 0, 0.35)) * (h > 0.01 || steep > 0.01 ? 0.92 : 1);   // dark faces, pale crests
      if (JUMPS.some((j) => Math.abs(s - (j.from + j.up)) < 1.3)) { c = [0.85, 0.28, 0.02]; v = 1; }
    } else v *= 1 + clamp(y - 0.5, 0, 1.5) * 0.25;
    return [c[0] * v, c[1] * v, c[2] * v];
  },

  spawns(world) {
    const on = (back) => { const t = world.track[(world.track.length - back) % world.track.length]; return { x: t.x, z: t.z, yaw: Math.atan2(t.tx, t.tz) }; };
    return { 'Grid (start/finish)': on(10), 'Before the whoops': on(world.track.length - Math.round(L + ARC - START - 10)) };
  },
};
