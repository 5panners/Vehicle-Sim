// Circuit de Vallmar (Vallmar), the Formula Apex layout since 2023: 4.657 km, 14 corners, clockwise.
//
// Geometry: the OpenStreetMap raceway ways of the current Grand Prix lap (the final chicane removed, Turn 14 flat out onto the
// 1 km pit straight), joined and lightly smoothed (tools/barcelona/build.py). Heights: the measured lap profile (124-150 m)
// aligned to the lap; the ground around it is the EU-DEM 25 m model shifted to match. Grandstands, buildings, the pit lane,
// gravel traps, woods, roads and car parks come from the same map data (barcelona-site.js), so they sit where they really are.
import { smoothstep } from '../../physics/math.js';
import { SURF } from '../Surfaces.js';
import { fbm } from '../noise.js';
import { CENTERLINE, LENGTH, ELEVATION, PIT_LANE } from './barcelona-track.js';
import { GROUND, PAINT } from './barcelona-site.js';

const N = CENTERLINE.length, SP = LENGTH / N;
const wrap = (s) => ((s % LENGTH) + LENGTH) % LENGTH;
const inRange = (s, a, b) => (a <= b ? s >= a && s <= b : s >= a || s <= b);
const near = (s, c, r) => Math.abs(((s - c + LENGTH * 1.5) % LENGTH) - LENGTH / 2) < r;

/** apex of each corner (lap metres from the finish line), from the traced line's curvature */
export const CORNERS = {
  'Turn 1': 840, 'Turn 2': 945, 'Turn 3': 1155, 'Turn 4': 1709, 'Turn 5': 2124, 'Turn 6': 2375, 'Turn 7': 2549,
  'Turn 8': 2634, 'Turn 9': 2899, 'Turn 10': 3484, 'Turn 11': 3614, 'Turn 12': 3790, 'Turn 13': 4063, 'Turn 14': 4343,
};
const C = CORNERS;

// ---- track width (m): 14 on the pit straight, 12.5 round the lap, a little more at the slow corners' exits
const WIDTHS = [[0, 14], [700, 14], [880, 13], [1000, 12.5], [3420, 12.5], [3530, 13.5], [3600, 12.5], [4250, 12.5], [4420, 14], [LENGTH, 14]];
function widthAt(s) {
  s = wrap(s);
  for (let i = 1; i < WIDTHS.length; i++) if (s <= WIDTHS[i][0]) { const [a, wa] = WIDTHS[i - 1], [b, wb] = WIDTHS[i]; return wa + (wb - wa) * smoothstep(0, 1, (s - a) / (b - a)); }
  return 14;
}
// ---- camber (deg, + = right side lower): Turn 3 and Turn 9 lean in a little, Turn 14 too
const BANKS = [[C['Turn 3'], 2.5, 120], [C['Turn 9'], 2, 70], [C['Turn 14'], 1.5, 90]];
const bank = (s) => BANKS.reduce((a, [c, deg, r]) => a + deg * smoothstep(r, r * 0.3, Math.abs(((s - c + LENGTH * 1.5) % LENGTH) - LENGTH / 2)), 0);

// ---- the pit lane (right of the pit straight): its centreline offset along the lap, from the map
const PIT_PTS = PIT_LANE.map(([s, lat]) => [s, lat]);
export const PIT = { entry: PIT_PTS[0][0], exit: PIT_PTS[PIT_PTS.length - 1][0], from: 0, to: 0 };
const pitRel = (s) => wrap(s - PIT.entry), PIT_SPAN = wrap(PIT.exit - PIT.entry);
const PIT_PROFILE = PIT_PTS.map(([s, lat]) => [pitRel(s), lat]).sort((a, b) => a[0] - b[0]);
{ // the full-width lane: where the offset is over 12 m
  const wide = PIT_PROFILE.filter(([, lat]) => lat > 12.5);
  PIT.from = wrap(PIT.entry + wide[0][0]); PIT.to = wrap(PIT.entry + wide[wide.length - 1][0]);
}
const PIT_HALF = 5;                                          // the lane is 10 m wide (fast lane and working lane)
function pitCentre(s) {
  const r = pitRel(s); if (r > PIT_SPAN) return null;
  const P = PIT_PROFILE;
  for (let i = 1; i < P.length; i++) if (r <= P[i][0]) { const [a, la] = P[i - 1], [b, lb] = P[i]; return la + (lb - la) * (r - a) / ((b - a) || 1); }
  return P[P.length - 1][1];
}
/** [inner, outer] lateral offsets of the pit lane (+ = right), or null away from it */
function pitBand(s, hw) {
  const c = pitCentre(s); if (c === null) return null;
  const inner = Math.max(hw - 0.2, c - PIT_HALF), outer = c + PIT_HALF;
  return outer - inner > 1 ? [inner, outer] : null;
}

// ---- run-off: asphalt beside the corners (Vallmar's run-off is mostly tarmac, painted near the kerbs, gravel further out at
// some corners: the gravel itself comes from the map). [apex, from, to, depth beyond the edge]; the side is the corner's outside.
const TARMAC = [
  [C['Turn 1'], -40, 160, 26], [C['Turn 2'], -10, 90, 14], [C['Turn 3'], -60, 120, 10], [C['Turn 4'], -60, 90, 16], [C['Turn 5'], -50, 90, 22],
  [C['Turn 7'], -40, 60, 10], [C['Turn 9'], -60, 80, 12], [C['Turn 10'], -60, 110, 26], [C['Turn 12'], -50, 80, 16], [C['Turn 13'], -60, 90, 16],
  [C['Turn 14'], -70, 140, 14],
];
// inside run-off (painted tarmac on the inside of the slow corners): [apex, from, to, depth]
const INSIDE = [[C['Turn 1'], -30, 60, 8], [C['Turn 5'], -30, 40, 6], [C['Turn 10'], -40, 50, 12], [C['Turn 13'], -40, 60, 10], [C['Turn 14'], -30, 80, 9]];
const RAMP = 25;
const zoneDepth = (zones, s, side) => {
  s = wrap(s); let best = 0;
  for (const [c, a, b, depth, zs] of zones) {
    if (zs !== side) continue;
    const into = wrap(s - (c + a)), len = b - a;
    if (into > len) continue;
    best = Math.max(best, depth * smoothstep(0, RAMP, into) * smoothstep(0, RAMP, len - into));
  }
  return best;
};
const tarmacDepth = (s, side) => Math.max(zoneDepth(TARMAC, s, side), zoneDepth(INSIDE, s, side));

// ---- the ground: the DEM grid (heights above the base, row 0 = north edge)
const G = GROUND, GN = G.n;
function groundAt(x, z) {
  const fx = Math.min(GN - 1.001, Math.max(0, (x - G.x0) / G.step)), fz = Math.min(GN - 1.001, Math.max(0, (z - G.z0) / G.step));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * GN + i, h = G.h;
  // a smooth (cubic) blend between the 40 m posts so the slopes don't look faceted
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  return (h[k] * (1 - su) + h[k + 1] * su) * (1 - sv) + (h[k + GN] * (1 - su) + h[k + GN + 1] * su) * sv;
}
// ---- surface classes from the map (2 m grid): 0 grass, 1 asphalt, 2 gravel, 3 woodland, 4 scrub, 5 field, 6 water
let PCLS = null;
function paintClass(x, z) {
  if (!PCLS) {
    PCLS = new Uint8Array(PAINT.n * PAINT.n); let k = 0;
    for (const tok of PAINT.rle.split(' ')) { const [c, v] = tok.split('.'); PCLS.fill(+v, k, k + +c); k += +c; }
  }
  const i = Math.floor((x + PAINT.half) / PAINT.res), j = Math.floor((z + PAINT.half) / PAINT.res);
  return i < 0 || j < 0 || i >= PAINT.n || j >= PAINT.n ? 0 : PCLS[j * PAINT.n + i];
}
export { paintClass };

export default {
  id: 'vallmar',
  name: 'Circuit de Vallmar',
  length: LENGTH,
  size: 1800,
  trackWidth: 12.5,
  botMargin: 1.3,
  kerbs: 'corners',
  kerbCurvature: 0.009,      // kerbs where the radius is under ~110 m
  runoff: 0.8,
  blend: 30,
  scenery: 'barcelona',
  corners: CORNERS,
  pit: PIT,
  signedBank: true,
  tracksideRibbons: true,
  flatReach: 40,
  meshStep: 2.5,
  trackPoints: CENTERLINE.map(([x, z], i) => { const s = i * SP; return [x, z, ELEVATION[i], bank(s), widthAt(s)]; }),
  dist(world, sample) { return sample.i * LENGTH / world.trackLength; },
  sampleAt(world, s) { return world.track[Math.round(wrap(s) * world.trackLength / LENGTH) % world.trackLength]; },
  outside(world, s) { let c = 0; for (let d = -40; d <= 40; d += 4) c += this.sampleAt(world, s + d).curv; return -Math.sign(c || 1); },
  pitBand(world, sample) { return pitBand(this.dist(world, sample), sample.w / 2); },
  tarmacDepth(world, sample, side) { return tarmacDepth(this.dist(world, sample), side); },

  prepare(world) {
    for (const z of TARMAC) z[4] ??= this.outside(world, z[0]);
    for (const z of INSIDE) z[4] ??= -this.outside(world, z[0]);
    for (const t of world.track) { const d = this.dist(world, t); t.noKerbR = inRange(d, PIT.entry - 10, PIT.from + 10) || inRange(d, PIT.to - 10, PIT.exit + 10); }
  },
  // the pit lane, the garages' apron and the run-off are kept flat beside the track
  flatWidth(s, lat, world) {
    const d = this.dist(world, s), side = Math.sign(lat), pb = side > 0 && pitBand(d, s.w / 2);
    return Math.max(tarmacDepth(d, side), pb ? pb[1] + 18 - s.w / 2 : 0);
  },

  terrain(x, z) { return groundAt(x, z) + fbm(x * 0.02, z * 0.02, 3) * 0.35 + fbm(x * 0.09 + 5, z * 0.09, 2) * 0.08; },
  paint(x, z) {
    const c = paintClass(x, z);
    return c === 1 ? SURF.Asphalt : c === 2 ? SURF.Gravel : c === 5 ? SURF.Dirt : SURF.Grass;
  },
  paintTrackside(x, z, s, lat, d, hw, world) {
    const dist = this.dist(world, s), pb = lat > 0 && pitBand(dist, hw);
    if (pb && lat >= pb[0] - 0.4 && lat <= pb[1] + 0.2) return SURF.Asphalt;                        // pit lane
    if (lat > 0 && inRange(dist, PIT.from, PIT.to) && pb && lat > pb[1] && lat < pb[1] + 9) return SURF.Concrete;   // garage apron
    const t = tarmacDepth(dist, Math.sign(lat));
    if (t > 0 && d < hw + t) return SURF.Asphalt;
    if (d < hw + (s.kerb ? 3.2 : 1.0)) return SURF.Asphalt;                                          // the painted strip beyond the kerbs (a narrow edge on the straights)
    return undefined;
  },
  groundTint(x, z, world, sid) {
    if (sid !== SURF.Grass) return 1;
    const c = paintClass(x, z);
    if (c === 3) return 0.72;                                                        // under the pines
    if (c === 4) return 0.86;                                                        // scrub
    const ti = world.trackInfo(x, z);
    if (ti.index >= 0 && ti.dist < 60) return Math.floor(this.dist(world, world.track[ti.index]) / 7) % 2 ? 0.95 : 1.06;   // mown verges
    return 1.0;
  },
  surfaceColor(sid) {
    if (sid === SURF.Grass) return [0.2, 0.37, 0.12];
    if (sid === SURF.Gravel) return [0.71, 0.64, 0.52];                             // the pale local gravel traps
    if (sid === SURF.Dirt) return [0.62, 0.52, 0.36];                               // dry fields around the circuit
    return null;
  },
  sky: { top: 0x4c86d6, bottom: 0xd5e3ee, fog: 0xcad9e4, sun: 2.2, hemi: 1.25, fogNear: 350, fogFar: 2800 },

  // concrete walls topped with catch fencing round the lap, set back to the end of the run-off and gravel
  walls(world) {
    const T = world.track, M = T.length;
    // how far the run-off reaches on one side: the tarmac zone, then any gravel from the map, out to 60 m
    const runoff = (s, side) => {
      const hw = s.w / 2, dist = this.dist(world, s); let r = Math.max(4.5, tarmacDepth(dist, side) + 1.5);
      for (let o = r; o < 60; o += 1.5) {
        const x = s.x + s.rx * (hw + o) * side, z = s.z + s.rz * (hw + o) * side, c = paintClass(x, z);
        if (c === 2) r = o + 2.5;                                       // gravel: the wall goes beyond it
        else if (o > r + 4) break;
      }
      return r;
    };
    for (const side of [-1, 1]) {
      let run = [];
      const flush = () => { if (run.length > 2) world.addWall(run, { height: 1.05, thickness: 0.6, style: 'concrete', fence: true }); run = []; };
      for (let i = 0; i < M; i += 3) {
        const s = T[i], dist = this.dist(world, s), hw = s.w / 2;
        if (side > 0 && inRange(dist, PIT.entry - 5, PIT.exit + 5)) { flush(); continue; }           // the pit wall and the lane's own walls take over
        let off = hw + runoff(s, side);
        if (s.curv * side > 0) { const R = 1 / Math.max(1e-4, Math.abs(s.curv)); off = Math.min(off, Math.max(hw + 2, R - 4)); }   // the inside of a hairpin can't fold over
        const x = s.x + s.rx * off * side, z = s.z + s.rz * off * side;
        const info = world.trackInfo(x, z), other = T[info.index];
        if (other) {                                                                                  // never across another leg of the circuit
          const gap = Math.abs(info.index - i), wrapGap = Math.min(gap, M - gap);
          if (wrapGap > 40 && info.dist < other.w / 2 + 5) { flush(); continue; }
        }
        run.push([x, z]);
      }
      flush();
    }
    // the pit wall (between the straight and the lane) and the wall along the back of the lane's entry and exit
    const pw = [], back = [];
    for (let i = 0; i < M; i += 2) {
      const s = T[i], dist = this.dist(world, s), hw = s.w / 2, pb = pitBand(dist, hw);
      if (!pb) continue;
      const k = wrap(dist - PIT.entry);
      if (pb[0] - hw > 1.6) pw.push({ k, p: [s.x + s.rx * (hw + Math.min(1.4, (pb[0] - hw) * 0.5)), s.z + s.rz * (hw + Math.min(1.4, (pb[0] - hw) * 0.5))] });
      if (!inRange(dist, PIT.from, PIT.to)) back.push({ k, p: [s.x + s.rx * (pb[1] + 1.2), s.z + s.rz * (pb[1] + 1.2)] });
    }
    pw.sort((a, b) => a.k - b.k);
    world.addWall(pw.map((q) => q.p), { height: 1.1, thickness: 0.5, style: 'pitwall', fence: true });
    back.sort((a, b) => a.k - b.k);
    let seg = [];
    for (let j = 0; j < back.length; j++) {                                                          // entry and exit are two separate runs
      if (seg.length && back[j].k - back[j - 1].k > 10) { if (seg.length > 2) world.addWall(seg, { height: 1.0, thickness: 0.5, style: 'concrete' }); seg = []; }
      seg.push(back[j].p);
    }
    if (seg.length > 2) world.addWall(seg, { height: 1.0, thickness: 0.5, style: 'concrete' });
  },

  spawns(world) {
    const on = (s, lat = 0) => { const t = this.sampleAt(world, s); return { x: t.x + t.rx * lat, z: t.z + t.rz * lat, yaw: Math.atan2(t.tx, t.tz) }; };
    const out = { 'Grid (start/finish)': on(-30, -3.5), 'Pit lane': on(PIT.from + 120, (pitCentre(PIT.from + 120) ?? 14)) };
    for (const k of Object.keys(C)) out[k] = on(C[k] - 220);
    return out;
  },
};
