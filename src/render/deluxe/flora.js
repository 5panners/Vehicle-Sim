// Deluxe flora: chunky rounded trees with painted light-to-shade crowns, layered pines, bushes, boulders and flower drifts,
// all instanced; the leaves sway in the wind.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../../world/noise.js';
import { time, isLawn, outerHeight } from './ground.js';

const C = (h) => new THREE.Color(h).offsetHSL(0, -0.14, 0);      // foliage a touch greyer than painted
const _v = new THREE.Vector3(), _n = new THREE.Vector3();

/** give a geometry vertex colours (and, for foliage, soft normals around `centre` and a sway weight) */
function paint(geo, colorAt, { centre = null, sway = 0 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const p = g.attributes.position, n = g.attributes.normal, col = new Float32Array(p.count * 3), sw = new Float32Array(p.count), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    if (centre) { _n.copy(_v).sub(centre).normalize(); n.setXYZ(i, _n.x, _n.y, _n.z); }
    colorAt(c, _v); col.set([c.r, c.g, c.b], i * 3);
    sw[i] = sway;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSway', new THREE.BufferAttribute(sw, 1));
  return g;
}

/** a lumpy ball of leaves */
function blob(x, y, z, r, lo, hi, crown, rand, detail = 1, squash = 0.86) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position, seed = rand() * 100;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const k = 1 + 0.2 * Math.sin(_v.x * 4.1 / r + seed) * Math.sin(_v.y * 3.7 / r + seed * 2) * Math.sin(_v.z * 4.6 / r) + 0.09 * Math.sin((_v.x + _v.z) * 9 / r + seed);
    p.setXYZ(i, _v.x * k + x, _v.y * k * squash + y, _v.z * k + z);
  }
  g.computeVertexNormals();
  const centre = new THREE.Vector3(x, y - r * 0.15, z).lerp(crown.c, 0.35);
  return paint(g, (c, v) => { const t = THREE.MathUtils.clamp((v.y - (crown.c.y - crown.r)) / (crown.r * 2), 0, 1); c.copy(lo).lerp(hi, Math.pow(t, 1.3)); }, { centre, sway: 1 });
}

function trunk(h, r, color = 0x7a4a2b) {
  const g = new THREE.CylinderGeometry(r * 0.6, r, h, 8, 3); g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); const flare = y < h * 0.2 ? 1.5 - y / (h * 0.4) : 1; p.setX(i, p.getX(i) * flare + Math.sin(y * 0.7) * 0.1); p.setZ(i, p.getZ(i) * flare); }
  g.computeVertexNormals();
  const base = C(color);
  return paint(g, (c, v) => c.copy(base).multiplyScalar(0.55 + 0.75 * Math.min(1, v.y / h)));
}

function roundTree(seed, lo, hi, { h = 4.2, r = 3.1, n = 7, detail = 1 } = {}) {
  const rand = rng(seed), crown = { c: new THREE.Vector3(0, h + r * 0.55, 0), r: r * 1.35 }, parts = [trunk(h + 0.8, 0.5)];
  parts.push(blob(0, crown.c.y, 0, r * 0.86, C(lo), C(hi), crown, rand, Math.min(1, detail)));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + rand() * 0.5, up = rand() * 1.5 - 0.45, rr = r * (0.42 + rand() * 0.2);
    parts.push(blob(Math.cos(a) * r * 0.68, crown.c.y + up * r * 0.55, Math.sin(a) * r * 0.68, rr, C(lo), C(hi), crown, rand, 1));
  }
  parts.push(blob(0.2, crown.c.y + r * 0.72, -0.1, r * 0.55, C(lo), C(hi), crown, rand, 1));
  return mergeGeometries(parts);
}

function pine(seed, lo, hi, { h = 11, r = 2.9, tiers = 5, seg = 11 } = {}) {
  const rand = rng(seed), parts = [trunk(2.4, 0.4, 0x6b3f26)], a = C(lo), b = C(hi);
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), rr = r * (1 - 0.68 * k), th = h * 0.34 * (1 - 0.2 * k), y = 1.7 + k * (h - 1.7 - th);
    const g = new THREE.ConeGeometry(rr, th, seg, 1, true); g.translate(0, y + th / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < y + 0.01) { const j = Math.atan2(p.getZ(i), p.getX(i)); const s = 1 + 0.2 * Math.sin(j * (seg / 2) * 2 + t + rand() * 0.01); p.setX(i, p.getX(i) * s); p.setZ(i, p.getZ(i) * s); p.setY(i, y - 0.16 * s); }
    g.computeVertexNormals();
    parts.push(paint(g, (c, v) => { const u = THREE.MathUtils.clamp((v.y - y) / th, 0, 1); c.copy(a).lerp(b, 0.18 + 0.82 * (1 - u) * 0.55 + k * 0.4); }, { sway: 0.5 }));
  }
  return mergeGeometries(parts);
}

function bush(seed, lo, hi) {
  const rand = rng(seed), crown = { c: new THREE.Vector3(0, 0.5, 0), r: 1.1 }, parts = [];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; parts.push(blob(i ? Math.cos(a) * 0.65 : 0, i ? 0.32 : 0.6, i ? Math.sin(a) * 0.65 : 0, i ? 0.55 : 0.75, C(lo), C(hi), crown, rand, i ? 0 : 1)); }
  return mergeGeometries(parts);
}

function boulder(seed) {
  const rand = rng(seed), g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, k = [rand() * 9, rand() * 9];
  for (let i = 0; i < p.count; i++) { _v.fromBufferAttribute(p, i); const s = 1 + 0.35 * Math.sin(_v.x * 2.3 + k[0]) * Math.sin(_v.z * 2.9 + k[1]) + 0.18 * Math.sin(_v.y * 5 + k[0]); p.setXYZ(i, _v.x * s * 1.3, Math.max(-0.2, _v.y * s * 0.75), _v.z * s); }
  g.computeVertexNormals();
  return paint(g, (c, v) => c.set(v.y > 0.45 ? 0x7da84a : 0x8f96a6).multiplyScalar(0.75 + 0.3 * Math.min(1, v.y + 0.4)));
}

export function foliageMaterial(sway = 0.16) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSway; uniform float uTime; varying float vLeaf; varying vec3 vObj;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3][0]*0.13 + instanceMatrix[3][2]*0.11;
        #else
          float ph = 0.0;
        #endif
        transformed.x += aSway * ${sway.toFixed(3)} * (sin(uTime*1.3 + ph) + 0.35*sin(uTime*3.7 + ph + position.y*1.9));
        transformed.z += aSway * ${(sway * 0.6).toFixed(3)} * sin(uTime*1.1 + ph*1.7 + position.x);
        vLeaf = aSway; vObj = position;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLeaf; varying vec3 vObj;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // leaf dapple, and a little light coming through so the shaded side stays colourful
        float dap = sin(vObj.x*5.3 + sin(vObj.y*4.1))*sin(vObj.y*6.1 + sin(vObj.z*3.7))*sin(vObj.z*5.7 + sin(vObj.x*4.3));
        diffuseColor.rgb *= 1.0 + vLeaf * (smoothstep(0.08, 0.35, dap)*0.28 - smoothstep(0.08, 0.35, -dap)*0.2);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLeaf * 0.09;');
  };
  mat.customProgramCacheKey = () => `deluxe-foliage-${sway}`;
  return mat;
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();
function scatter(group, geo, mat, list, { cast = true, receive = false } = {}) {
  if (!list.length) return;
  const im = new THREE.InstancedMesh(geo, mat, list.length), c = new THREE.Color();
  list.forEach((t, k) => {
    q.setFromAxisAngle(up, t.a); pos.set(t.x, t.y, t.z); sc.set(t.s, t.s * (t.sy ?? 1), t.s); m4.compose(pos, q, sc); im.setMatrixAt(k, m4);
    if (t.tint !== undefined) im.setColorAt(k, c.setScalar(t.tint));
  });
  im.castShadow = cast; im.receiveShadow = receive; group.add(im);
}

export function buildFlora(world, group, keepOut) {
  const rand = rng(777), half = world.half, map = world.map, T = world.track;
  const blocked = (x, z, r) => keepOut.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r + r) ** 2);
  const dist = (x, z) => { const i = world.trackInfo(x, z); return i.index >= 0 ? i.dist : 999; };
  const paddock = (x, z) => { const i = world.trackInfo(x, z); if (i.index < 0 || i.lat <= 0 || i.dist > 62) return false; const d = map.dist(world, T[i.index]); return d > map.pit.from - 20 || d < map.pit.to + 20; };
  const mat = foliageMaterial();

  // ---- trees: groves close to the circuit, a thick belt further out, forests climbing the hills
  const kinds = [
    roundTree(3, 0x1f6b25, 0x8fd92b), roundTree(11, 0x0f5c3a, 0x4fc455, { h: 5, r: 2.7 }), roundTree(23, 0x3d7a14, 0xd9e83a, { h: 3.6, r: 2.8, n: 6 }),
    pine(5, 0x0b4637, 0x3fae5a), pine(9, 0x12513a, 0x79c94a, { h: 13, r: 3.1, tiers: 6 }),
    roundTree(31, 0xc2417f, 0xffb3d1, { h: 3.4, r: 2.5, n: 6 }), roundTree(41, 0xc2521a, 0xffc22e, { h: 3.8, r: 2.6, n: 6 }),
  ];
  const lists = kinds.map(() => []), placed = [];
  const addTree = (x, z, kind, s) => { lists[kind].push({ x, z, y: world.heightAtGrid(x, z) - 0.25, a: rand() * 6.283, s, tint: 0.88 + rand() * 0.24 }); placed.push([x, z]); };
  const spaced = (x, z, d) => !placed.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < d * d);
  for (let tries = 0; tries < 30000 && placed.length < 115; tries++) {
    const x = (rand() * 2 - 1) * (half - 6), z = (rand() * 2 - 1) * (half - 6), d = dist(x, z);
    if (d < 15 || blocked(x, z, 5) || paddock(x, z) || !spaced(x, z, d < 45 ? 9 : 12)) continue;
    const cluster = Math.sin(x * 0.043) * Math.cos(z * 0.037) + Math.sin((x - z) * 0.019);
    if (cluster < -0.2 && rand() < 0.85) continue;                                        // leave open meadows between the groves
    const roll = rand();
    const kind = roll < 0.045 ? 5 : roll < 0.085 ? 6 : cluster > 0.7 ? 3 + (rand() < 0.5 ? 1 : 0) : (rand() * 3) | 0;
    addTree(x, z, kind, (d < 30 ? 0.72 : 0.9) + rand() * 0.45);
  }
  kinds.forEach((g, i) => scatter(group, g, mat, lists[i]));
  // distant forests: much lighter shapes
  const far = [roundTree(51, 0x1c6130, 0x7cc834, { n: 0, detail: 1, r: 3.8 }), pine(53, 0x0c4338, 0x46a75a, { tiers: 3, seg: 6, h: 12, r: 3.3 })], farLists = [[], []];
  for (let tries = 0, n = 0; tries < 30000 && n < 400; tries++) {
    const a = rand() * 6.283, r = half + 4 + Math.pow(rand(), 1.4) * 480, x = Math.cos(a) * r * (1 + 0.25 * Math.abs(Math.sin(a * 2))), z = Math.sin(a) * r * (1 + 0.25 * Math.abs(Math.sin(a * 2)));
    if (Math.max(Math.abs(x), Math.abs(z)) < half - 4) continue;
    if (Math.sin(x * 0.021) * Math.cos(z * 0.025) + Math.sin((x + z) * 0.011) < -0.1) continue;
    const y = outerHeight(world, x, z); if (y > 100) continue;
    farLists[rand() < 0.55 ? 1 : 0].push({ x, z, y: y - 1, a: rand() * 6.283, s: 0.9 + rand() * 0.9, tint: 0.85 + rand() * 0.25 }); n++;
  }
  far.forEach((g, i) => scatter(group, g, mat, farLists[i], { cast: false }));

  // ---- bushes and boulders
  const bushes = [bush(2, 0x1d6a22, 0x82d62c), bush(4, 0x0e5a3c, 0x46bd5e), bush(8, 0x3f7d18, 0xc6e23a)], bl = bushes.map(() => []);
  for (let tries = 0, n = 0; tries < 20000 && n < 420; tries++) {
    const x = (rand() * 2 - 1) * (half - 10), z = (rand() * 2 - 1) * (half - 10), d = dist(x, z);
    if (d < 9.5 || (d > 60 && rand() < 0.7) || blocked(x, z, 2) || paddock(x, z) || !isLawn(world, x, z, keepOut)) continue;
    bl[(rand() * 3) | 0].push({ x, z, y: world.heightAtGrid(x, z) - 0.12, a: rand() * 6.283, s: 0.5 + rand() * 0.8 }); n++;
  }
  bushes.forEach((g, i) => scatter(group, g, mat, bl[i], { cast: false, receive: true }));
  const rocks = [boulder(6), boulder(14)], rl = [[], []];
  for (let tries = 0, n = 0; tries < 8000 && n < 90; tries++) {
    const x = (rand() * 2 - 1) * (half - 14), z = (rand() * 2 - 1) * (half - 14), d = dist(x, z);
    if (d < 11 || d > 80 || blocked(x, z, 3) || paddock(x, z) || !isLawn(world, x, z, keepOut)) continue;
    rl[n % 2].push({ x, z, y: world.heightAtGrid(x, z), a: rand() * 6.283, s: 0.35 + rand() * rand() * 1.5 }); n++;
  }
  rocks.forEach((g, i) => scatter(group, g, mat, rl[i], { receive: true }));

  // ---- flower drifts
  const colours = [0xffffff, 0xffd21f, 0xff5fb0, 0xb06bff, 0xff7a29];
  const flowers = colours.map((col) => {
    const head = new THREE.OctahedronGeometry(0.08, 0); head.scale(1, 0.55, 1); head.translate(0, 0.27, 0);
    const stem = new THREE.CylinderGeometry(0.008, 0.008, 0.26, 3, 1, true); stem.translate(0, 0.13, 0);
    const petal = C(col), green = C(0x2f8a24);
    return mergeGeometries([paint(head, (c) => c.copy(petal), { sway: 0.2 }), paint(stem, (c) => c.copy(green))]);
  });
  const fl = flowers.map(() => []);
  for (let patch = 0, tries = 0; patch < 460 && tries < 9000; tries++) {
    const i = (rand() * T.length) | 0, t = T[i], side = rand() < 0.5 ? -1 : 1, off = t.w / 2 + 3 + Math.pow(rand(), 1.7) * 26;
    const cx = t.x + t.rx * off * side, cz = t.z + t.rz * off * side;
    if (!isLawn(world, cx, cz, keepOut)) continue;
    patch++;
    const kind = (rand() * colours.length) | 0;
    for (let f = 0; f < 16; f++) {
      const x = cx + (rand() - 0.5) * 3.2, z = cz + (rand() - 0.5) * 3.2;
      if (isLawn(world, x, z, keepOut)) fl[kind].push({ x, z, y: world.heightAtGrid(x, z) - 0.02, a: rand() * 6.283, s: 0.8 + rand() * 0.8 });
    }
  }
  flowers.forEach((g, i) => scatter(group, g, mat, fl[i], { cast: false }));
}
