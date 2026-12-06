import * as THREE from 'three';
import { rng, fbm } from '../../world/noise.js';
import { mergeParts, bannerTexture } from './lowpoly.js';
import { TreeTiles } from './treelod.js';
import { BOULDERS } from '../../world/maps/rockies.js';

/**
 * Rocky Mountain Climb surroundings: spruce forest thinning out up to the tree line (snow-laden higher up), big faceted
 * boulders (the collidable ones the road weaves round, and plenty more scattered about), mountain streams with a flowing
 * surface where the road jumps them, a ring of distant snow peaks, and the summit finish arch.
 */
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- a spruce: trunk and tiers of dark boughs, optionally weighed down with snow
function spruce(seed, h, snowy) {
  const r = rng(seed), parts = [], greens = [0x2f5e3c, 0x356b3f, 0x2a5638, 0x417a48];
  const trunk = new THREE.CylinderGeometry(0.2, 0.36, h * 0.3, 5); trunk.translate(0, h * 0.15, 0); parts.push({ geo: trunk, color: 0x5a4030 });
  const tiers = 6;
  for (let k = 0; k < tiers; k++) {
    const y = h * (0.12 + 0.135 * k), rad = h * 0.2 * Math.pow(1 - k / (tiers + 0.6), 0.85), ch = h * 0.3;
    const cone = new THREE.ConeGeometry(rad, ch, 7); cone.rotateY(r() * 3); cone.translate((r() - 0.5) * 0.25, y + ch / 2, (r() - 0.5) * 0.25);
    parts.push({ geo: cone, color: greens[(r() * 4) | 0] });
    if (snowy) { const cap = new THREE.ConeGeometry(rad * 0.8, ch * 0.5, 7); cap.rotateY(r() * 3); cap.translate(0, y + ch * 0.78, 0); parts.push({ geo: cap, color: 0xe6eef8 }); }
  }
  return mergeParts(parts);
}
function farSpruce(seed, h, snowy) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.3, 0.4, h * 0.3, 4); trunk.translate(0, h * 0.15, 0); parts.push({ geo: trunk, color: 0x5a4030 });
  for (let k = 0; k < 3; k++) { const rad = h * 0.2 * (1 - k * 0.3), ch = h * 0.5, cone = new THREE.ConeGeometry(rad, ch, 5); cone.translate(0, h * (0.2 + k * 0.22) + ch / 2, 0); parts.push({ geo: cone, color: snowy ? (k > 0 ? 0xd2e0d8 : 0x3a6a46) : 0x356b3f }); }
  return mergeParts(parts);
}

// ---- a chunky faceted boulder
function boulder(seed, snowCap) {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(1, 1).toNonIndexed(), p = g.attributes.position, jit = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; let j = jit.get(key); if (!j) jit.set(key, (j = 0.74 + r() * 0.5));
    let y = p.getY(i); if (y < -0.2) y = -0.2 + (y + 0.2) * 0.4;
    p.setXYZ(i, p.getX(i) * j, y * j * 0.9, p.getZ(i) * j);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let f = 0; f < p.count; f += 3) {
    const ny = (n.getY(f) + n.getY(f + 1) + n.getY(f + 2)) / 3, v = 0.8 + r() * 0.35, tone = r();
    c.setRGB(0.4 * v + tone * 0.06, 0.35 * v, 0.3 * v - tone * 0.03);
    if (tone > 0.9) c.setRGB(0.5, 0.33, 0.18);                                         // a lichen-stained facet
    if (snowCap && ny > 0.42) c.setRGB(0.9, 0.93, 0.98);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (f + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function buildRockiesScenery(view) {
  const { world, scene } = view, map = world.map, T = world.track, M = T.length, CLIMB = map.mountain.climb;
  const group = new THREE.Group(); scene.add(group);
  const rand = rng(4242);
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const alt = (x, z) => Math.min(1.2, Math.max(0, world.heightAtGrid(x, z) / CLIMB));
  const slopeAt = (x, z) => Math.hypot(world.heightAtGrid(x + 2, z) - world.heightAtGrid(x - 2, z), world.heightAtGrid(x, z + 2) - world.heightAtGrid(x, z - 2)) / 4;
  const roadDist = (x, z) => { const i = world.trackInfo(x, z); return i.index >= 0 ? i.dist - T[i.index].w / 2 : 99; };
  const keepOut = [...BOULDERS.map((b) => ({ x: b.x, z: b.z, r: b.r + 2 })), ...map.gullies.map((g) => ({ x: g.x, z: g.z, r: 0 }))];
  const nearStream = (x, z) => map.gullies.some((g) => Math.abs(x - g.x) < 45 && Math.abs(z - g.z) < 9);

  // ============================================================ forest (tiled, each tree fading between two models by its distance)
  const VARIANTS = [
    { geo: spruce(3, 22, false), far: farSpruce(3, 22, false), w: 30, alt: [0, 0.5] }, { geo: spruce(8, 27, false), far: farSpruce(8, 27, false), w: 26, alt: [0, 0.5] },
    { geo: spruce(15, 17, false), far: farSpruce(15, 17, false), w: 20, alt: [0, 0.6] }, { geo: spruce(21, 31, false), far: farSpruce(21, 31, false), w: 12, alt: [0, 0.4] },
    { geo: spruce(33, 19, true), far: farSpruce(33, 19, true), w: 24, alt: [0.3, 1] }, { geo: spruce(41, 24, true), far: farSpruce(41, 24, true), w: 20, alt: [0.3, 1] },
  ];
  const TILE = 200, tiles = new Map(); let placed = 0;
  for (let tries = 0; tries < 700000 && placed < 8500; tries++) {
    const x = (rand() * 2 - 1) * (world.half - 8), z = (rand() * 2 - 1) * (world.half - 8), a = alt(x, z);
    const dens = (1 - smooth(0.36, 0.64, a + 0.05 * fbm(x * 0.01, z * 0.01, 2))) * (0.45 + 0.9 * (0.5 + fbm(x * 0.012 + 4, z * 0.012, 2)));
    if (dens <= 0 || rand() > dens) continue;
    if (slopeAt(x, z) > 1.0 || roadDist(x, z) < 9 || nearStream(x, z) || keepOut.some((k) => k.r && (k.x - x) ** 2 + (k.z - z) ** 2 < k.r * k.r)) continue;
    const ok = VARIANTS.map((v, i) => (a >= v.alt[0] && a <= v.alt[1] ? i : -1)).filter((i) => i >= 0);
    if (!ok.length) continue;
    let r = rand() * ok.reduce((s, i) => s + VARIANTS[i].w, 0), vi = ok[0];
    for (const i of ok) { r -= VARIANTS[i].w; if (r <= 0) { vi = i; break; } }
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, VARIANTS.map(() => []));
    tiles.get(key)[vi].push([x, z, (0.7 + rand() * 0.7) * (1 - 0.35 * smooth(0.3, 0.65, a)), rand() * 6.28]);
    placed++;
  }
  const trees = new TreeTiles(group, 230, 340), tint = new THREE.Color();
  view.updaters.push((camera) => trees.update(camera));
  for (const [key, lists] of tiles) {
    const [tx, tz] = key.split(',').map(Number), cx = (tx + 0.5) * TILE, cz = (tz + 0.5) * TILE;
    const near = new THREE.Group(), far = new THREE.Group();
    lists.forEach((list, vi) => {
      if (!list.length) return;
      const hi = new THREE.InstancedMesh(VARIANTS[vi].geo, trees.near, list.length), lo = new THREE.InstancedMesh(VARIANTS[vi].far, trees.far, list.length);
      list.forEach(([x, z, s, r], i) => {
        q.setFromAxisAngle(up, r);
        m4.compose(V.set(x - cx, world.heightAtGrid(x, z) - 0.2, z - cz), q, S.set(s, s * (0.9 + rand() * 0.3), s));
        hi.setMatrixAt(i, m4); lo.setMatrixAt(i, m4);
        const c = tint.setHSL(0, 0, 0.84 + rand() * 0.3); hi.setColorAt(i, c); lo.setColorAt(i, c);
      });
      hi.computeBoundingSphere(); lo.computeBoundingSphere(); hi.castShadow = true; hi.receiveShadow = true;
      near.add(hi); far.add(lo);
    });
    trees.add(cx, cz, TILE, near, far);
  }

  // ============================================================ boulders
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const geos = [boulder(1, false), boulder(2, false), boulder(3, true), boulder(4, true)];
  const sets = geos.map(() => []);
  const addRock = (x, y, z, sx, sy, sz, yaw, snowy) => { const v = (snowy ? 2 : 0) + (rand() < 0.5 ? 0 : 1); sets[v].push([x, y, z, sx, sy, sz, yaw]); };
  for (const b of BOULDERS) {                                                      // the ones with collision: a little bigger than the wall round them
    const y = world.heightAtGrid(b.x, b.z), a = y / CLIMB;
    addRock(b.x, y - 0.6, b.z, b.r * 1.12, b.h * 1.1, b.r * 1.12, b.yaw, a > 0.3);
  }
  for (let tries = 0, n = 0; tries < 60000 && n < 600; tries++) {                 // scattered rocks, thick beside the road and on the slopes
    const i = (rand() * M) | 0, t = T[i], side = rand() < 0.5 ? -1 : 1, off = t.w / 2 + 2.5 + Math.pow(rand(), 1.6) * 90;
    const x = t.x + t.rx * side * off, z = t.z + t.rz * side * off;
    if (Math.abs(x) > world.half - 6 || Math.abs(z) > world.half - 6 || roadDist(x, z) < 6 || nearStream(x, z)) continue;
    const big = rand() < 0.07, s = big ? 2.6 + rand() * 3.2 : 0.5 + Math.pow(rand(), 2) * 2.1, a = alt(x, z);
    addRock(x, world.heightAtGrid(x, z) - s * 0.25, z, s * (0.9 + rand() * 0.5), s * (0.7 + rand() * 0.6), s * (0.9 + rand() * 0.5), rand() * 6.28, a > 0.3 && rand() < 0.85);
    n++;
  }
  sets.forEach((list, v) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geos[v], rockMat, list.length);
    list.forEach(([x, y, z, sx, sy, sz, yaw], i) => { q.setFromAxisAngle(up, yaw); m4.compose(V.set(x, y, z), q, S.set(sx, sy, sz)); mesh.setMatrixAt(i, m4); });
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh);
  });

  // ============================================================ streams
  const flow = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#8fcbe8'; g.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + rand() * 0.4})`; g.fillRect(rand() * 60, rand() * 256, 1 + rand() * 3, 6 + rand() * 26); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const water = new THREE.MeshStandardMaterial({ map: flow, color: 0xcfeaf8, transparent: true, opacity: 0.86, roughness: 0.12, metalness: 0.05, emissive: 0x16384c, emissiveIntensity: 0.4 });
  for (const gu of map.gullies) {
    const pos = [], uv = [], idx = []; let acc = 0;
    for (let k = 0, x = gu.x - 38; x <= gu.x + 38; x += 2, k++) {
      const z = gu.z + 0.0, y = world.heightAtGrid(x, z) + 0.34, w = 1.7 + 0.5 * Math.sin(x * 0.2);
      pos.push(x, y, z - w, x, y, z + w); uv.push(0, acc / 6, 1, acc / 6); acc += 2;
      if (k) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    group.add(new THREE.Mesh(g, water));
  }
  let tflow = 0; view.updaters.push(() => { tflow += 0.0035; flow.offset.y = -tflow; });

  // ============================================================ distant snow peaks, beyond the edge of the map
  {
    const NT = 220, NR = 7, pos = [], col = [], idx = [], c = new THREE.Color();
    for (let j = 0; j < NR; j++) for (let i = 0; i <= NT; i++) {
      const th = (i / NT) * Math.PI * 2, rad = 540 + j * 230 + 40 * fbm(Math.cos(th) * 3, Math.sin(th) * 3 + j, 2);
      const ridge = 1 - Math.abs(fbm(Math.cos(th) * 2.4 + j * 0.7, Math.sin(th) * 2.4, 3));
      const peak = (0.55 + 0.9 * ridge * ridge) * (0.5 + 0.5 * smooth(-0.4, 0.5, fbm(Math.cos(th) * 1.1, Math.sin(th) * 1.1, 2) + 0.2));
      const prof = [0, 0.32, 0.75, 1, 0.92, 0.7, 0.45][j];
      const y = -160 + (1000 + 1100 * peak) * prof + 90 * fbm(th * 9 + j, j * 3, 3);
      pos.push(Math.cos(th) * rad, y, Math.sin(th) * rad);
      const snow = smooth(900, 1350, y), forest = 1 - smooth(300, 700, y);
      c.setRGB(0.36 + 0.1 * ridge, 0.31 + 0.08 * ridge, 0.27); c.lerp(new THREE.Color(0x244535), forest * 0.7); c.lerp(new THREE.Color(0xeef3fa), snow);
      col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT; i++) { const a = j * (NT + 1) + i, b = a + 1, d = a + NT + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const ring = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    ring.userData.noBatch = true; scene.add(ring);
  }

  // ============================================================ summit finish arch
  {
    const t = T[M - 10], W = t.w, arch = new THREE.Group(), pm = new THREE.MeshLambertMaterial({ color: 0x2b2b2b });
    for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), pm); post.position.set(s * (W / 2 + 2.5), 4, 0); arch.add(post); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W + 6, 2.2, 0.7), new THREE.MeshLambertMaterial({ map: bannerTexture('SUMMIT FINISH', { bg: '#b71c1c', fg: '#ffffff', w: 1024, h: 160 }) })); beam.position.y = 8.2; arch.add(beam);
    arch.position.set(t.x, world.heightAtGrid(t.x, t.z), t.z); arch.rotation.y = Math.atan2(t.tx, t.tz); group.add(arch);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(W, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -4 }));
    line.rotation.x = -Math.PI / 2; line.rotation.z = Math.atan2(t.tx, t.tz); line.position.set(t.x, world.heightAtGrid(t.x, t.z) + 0.05, t.z); group.add(line);
  }
  return { trees: placed, rocks: sets.reduce((s, l) => s + l.length, 0) };
}
