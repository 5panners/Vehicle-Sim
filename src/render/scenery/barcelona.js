import * as THREE from 'three';
import { rng } from '../../world/noise.js';
import { mergeParts, broadleafTree, pineTree, farTree, garageFacade, bannerTexture } from './lowpoly.js';
import { TreeTiles } from './treelod.js';
import { STANDS, BUILDINGS, PARKING, TREE_ROWS, BRIDGES } from '../../world/maps/barcelona-site.js';
import { paintClass } from '../../world/maps/barcelona.js';

/**
 * Circuit de Vallmar surroundings, placed from the map data and modelled on onboard reference shots:
 *  - the painted run-off: a green band beyond every kerb, blue and red bands across the tarmac run-off, red on the insides
 *  - grandstands where they really are (the map's outlines), tiered and full; the covered main grandstand opposite the pits
 *  - the pit building and garages, the hospitality bridge over the back straight before Turn 10, the footbridges
 *  - concrete walls with catch fencing and sponsor boards (fictional names), overhead banners, the timing tower,
 *    big screens, TV cranes, distance boards and marshal posts
 *  - spectators on the grass banks, full car parks, Mediterranean pines and holm oaks in the mapped woods,
 *    and the hills of the valley on the horizon
 */
export function buildBarcelonaScenery(view) {
  const { world, scene } = view, map = world.map, T = world.track, M = T.length, L = map.length;
  const C = map.corners, PIT = map.pit;
  const rand = rng(1991);                                         // the circuit opened in 1991
  const idx = (d) => Math.round((((d % L) + L) % L) * M / L) % M;
  const frame = (d, lat = 0) => { const t = T[idx(d)], x = t.x + t.rx * lat, z = t.z + t.rz * lat; return { x, z, y: world.heightAtGrid(x, z), yaw: Math.atan2(t.tx, t.tz), t }; };
  const hw = (d) => T[idx(d)].w / 2;
  const inRange = (s, a, b) => (a <= b ? s >= a && s <= b : s >= a || s <= b);
  const gy = (x, z) => world.heightAtGrid(x, z);
  const keepOut = [];
  const group = new THREE.Group(); scene.add(group);

  // ---- materials
  const lam = (c, extra = {}) => new THREE.MeshLambertMaterial({ color: c, ...extra });
  const poly = (n = 3) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
  const mat = {
    concrete: lam(0xd8d5ce, { map: view.detail }), white: lam(0xf2f2ee), grey: lam(0x8d9196), dark: lam(0x2c2f33), steel: new THREE.MeshStandardMaterial({ color: 0xb8bec4, metalness: 0.7, roughness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2a4256, metalness: 0.6, roughness: 0.12 }), roof: lam(0xc9ccd0), red: lam(0xc8102e), orange: lam(0xff8a1f), black: lam(0x17191c),
    tarmac: lam(0x4c4e52, { map: view.detail, ...poly(2) }),
    green: lam(0x2f8f4e, poly(3)), blue: lam(0x2a62c9, poly(3)), redPaint: lam(0xc4262e, poly(3)), whitePaint: lam(0xf0f0ec, poly(4)), yellowPaint: lam(0xe9b824, poly(4)),
    apron: lam(0xa4a29b, { map: view.detail, ...poly(2) }),
  };
  const BOX = new THREE.BoxGeometry(1, 1, 1); BOX.translate(0, 0.5, 0);
  const box = (w, h, d, m, x, y, z, yaw = 0) => { const o = new THREE.Mesh(BOX, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.rotation.y = yaw; o.castShadow = h > 1.5; o.receiveShadow = true; group.add(o); return o; };
  const plane = (w, h, m, x, y, z, faceYaw, uRepeat = 1) => {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * uRepeat);
    const o = new THREE.Mesh(g, m); o.position.set(x, y + h / 2, z); o.rotation.y = faceYaw; group.add(o); return o;
  };
  const solidPoly = (pts, h) => world.addWall([...pts, pts[0]], { height: h, thickness: 0.6, style: 'building' });
  const repeatTex = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  /** how far out the wall stands on one side at lap distance d (the posts of banners and screens go just beyond it) */
  const _wl = [];
  const wallOffset = (d, side) => {
    const h = hw(d);
    const segD = (w, x, z) => { const u = Math.max(0, Math.min(1, ((x - w.ax) * w.dx + (z - w.az) * w.dz) / (w.len * w.len))); return Math.hypot(x - w.ax - w.dx * u, z - w.az - w.dz * u); };
    for (let o = h + 1; o < h + 80; o += 0.75) { const f = frame(d, side * o); if (world.wallsNear(f.x, f.z, 1, _wl).some((w) => w.style !== 'building' && segD(w, f.x, f.z) < 0.9)) return o + 1.2; }
    return h + 8;
  };

  // ============================================================ painted run-off and track edges
  {
    const edge = (side, a, b) => (t) => (side < 0 ? -(t.w / 2 + b(t)) : t.w / 2 + a(t));
    const edgeB = (side, a, b) => (t) => (side < 0 ? -(t.w / 2 + a(t)) : t.w / 2 + b(t));
    const band = (side, a, b, m, filter, y = 0.07, extra = {}) => view._ribbon({ offA: edge(side, a, b), offB: edgeB(side, a, b), yOff: y, mat: m, step: 2, cols: 2, filter, ...extra });
    for (const side of [-1, 1]) {
      const dep = (t) => map.tarmacDepth(world, t, side);
      const notPit = (t) => !(side > 0 && map.pitBand(world, t));
      // the asphalt run-off itself
      band(side, () => 1.2, (t) => Math.max(3.2, dep(t)), mat.tarmac, (t) => dep(t) > 3.4 && notPit(t), 0.05, { cols: 6, uvScale: 18 });
      // a green band beyond every kerb
      band(side, () => 1.2, () => 3.2, mat.green, (t) => t.kerb && notPit(t) && !(side > 0 && t.noKerbR));
      // blue then red across the wider run-off, with white lines between
      band(side, () => 3.2, (t) => Math.min(dep(t), 6.4), mat.blue, (t) => dep(t) > 6 && notPit(t), 0.075);
      band(side, () => 6.4, (t) => Math.min(dep(t), 9.6), mat.redPaint, (t) => dep(t) > 9.2 && notPit(t), 0.075);
      band(side, () => 6.3, () => 6.5, mat.whitePaint, (t) => dep(t) > 6.6 && notPit(t), 0.08);
    }
    // white edge lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2, ...poly(4) });
    view._ribbon({ offA: (t) => t.w / 2 - 0.22, offB: (t) => t.w / 2 - 0.02, yOff: 0.05, mat: lineMat, step: 1, filter: (t) => !t.noKerbR });
    view._ribbon({ offA: (t) => -(t.w / 2 - 0.02), offB: (t) => -(t.w / 2 - 0.22), yOff: 0.05, mat: lineMat, step: 1 });
    // the circuit's name painted along the blue band out of Turn 14 and Turn 1
    const name = repeatTex(new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 64; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#2a62c9'; g.fillRect(0, 0, 64, 512); g.save(); g.translate(32, 256); g.rotate(Math.PI / 2); g.fillStyle = '#f4f4f0'; g.font = 'bold 40px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('VALLMAR', 0, 0); g.restore(); return c; })()));
    const nameMat = lam(0xffffff, { map: name, ...poly(4) });
    for (const [a, b] of [[C['Turn 14'] + 10, C['Turn 14'] + 110], [C['Turn 1'] + 15, C['Turn 1'] + 100]]) {
      const side = map.outside(world, a);
      view._ribbon({ offA: (t) => (side < 0 ? -(t.w / 2 + 6.3) : t.w / 2 + 3.3), offB: (t) => (side < 0 ? -(t.w / 2 + 3.3) : t.w / 2 + 6.3), yOff: 0.085, mat: nameMat, from: idx(a), to: idx(b) + (b < a ? M : 0), step: 2, uvScale: 22, filter: (t) => map.tarmacDepth(world, t, side) > 6.5 });
    }
  }

  // ============================================================ pit lane and garage apron
  {
    const band = (t) => map.pitBand(world, t);
    const has = (t) => !!band(t);
    const i0 = idx(PIT.entry), i1 = idx(PIT.exit) + M;
    view._ribbon({ offA: (t) => (band(t) ? band(t)[0] : t.w / 2), offB: (t) => (band(t) ? band(t)[1] : t.w / 2), yOff: 0.06, mat: view.asphaltMaterial(), uvScale: 14, from: i0, to: i1, cols: 6, step: 1, filter: has });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2, ...poly(4) });
    view._ribbon({ offA: (t) => band(t)[1] - 0.25, offB: (t) => band(t)[1], yOff: 0.07, mat: lineMat, from: i0, to: i1, step: 1, filter: has });
    view._ribbon({ offA: (t) => band(t)[0] + 4.3, offB: (t) => band(t)[0] + 4.5, yOff: 0.07, mat: lineMat, from: idx(PIT.from), to: idx(PIT.to) + M, step: 1, filter: has });   // fast lane / working lane
    view._ribbon({ offA: (t) => band(t)[1], offB: (t) => band(t)[1] + 16, yOff: 0.06, cols: 3, mat: mat.apron, from: idx(PIT.from), to: idx(PIT.to) + M, step: 2, filter: has });
  }

  // ============================================================ sponsor boards on the walls (fictional names)
  const SPONSORS = [
    ['SOLARA', '#ffcc00', '#d40511'], ['PETRAMAR', '#00a19a', '#ffffff'], ['AERIA AIRWAYS', '#5c0632', '#ffffff'], ['BANCO CORVO', '#e30613', '#ffffff'],
    ['TEMPORA', '#141414', '#ffffff'], ['GRIPPA', '#ffd400', '#d50000'], ['NOVIQ', '#e2231a', '#ffffff'], ['HALCYON', '#016fd0', '#ffffff'],
    ['NUBIS CLOUD', '#232f3e', '#ff9900'], ['#VALLMARGP', '#1a1a1a', '#ffffff'], ['MERIDIA', '#0b1f4f', '#ffffff'], ['VOLTARA', '#ffffff', '#0a7d3e'],
  ];
  const adMat = SPONSORS.map(([t, bg, fg]) => { const x = repeatTex(bannerTexture(t, { bg, fg, w: 512, h: 96 })); return lam(0xffffff, { map: x, ...poly(2) }); });
  {
    const quads = adMat.map(() => ({ pos: [], uv: [] }));
    let runLen = 0, k = 0, prevEnd = null, nextSwitch = 0;
    const tmp = [];
    for (const w of world.walls) {
      if (w.style !== 'concrete' && w.style !== 'pitwall') continue;
      if (!prevEnd || Math.hypot(prevEnd[0] - w.ax, prevEnd[1] - w.az) > 0.5) { runLen = 0; nextSwitch = 0; }
      prevEnd = [w.bx, w.bz];
      if (runLen >= nextSwitch) { k = Math.floor(rand() * SPONSORS.length); nextSwitch = runLen + 36 + rand() * 50; }
      const nx = w.dz / w.len, nz = -w.dx / w.len, mx = (w.ax + w.bx) / 2, mz = (w.az + w.bz) / 2;
      const a = world.trackInfo(mx + nx * 2.5, mz + nz * 2.5), b = world.trackInfo(mx - nx * 2.5, mz - nz * 2.5);
      const sgn = a.dist < b.dist ? 1 : -1, off = w.t / 2 + 0.03, ox = nx * off * sgn, oz = nz * off * sgn;
      const y0 = w.base + 0.06, y1 = w.base + Math.min(w.height, 1.05) - 0.03, u0 = runLen / 5.6, u1 = (runLen + w.len) / 5.6;
      const q = quads[k], A = [w.ax + ox, w.az + oz], B = [w.bx + ox, w.bz + oz];
      // wound so the face looks toward the track
      const P = sgn > 0 ? [B, A] : [A, B], U = [u0, u1];                          // u always runs left to right as seen from the track
      q.pos.push(P[0][0], y0, P[0][1], P[1][0], y0, P[1][1], P[1][0], y1, P[1][1], P[0][0], y0, P[0][1], P[1][0], y1, P[1][1], P[0][0], y1, P[0][1]);
      q.uv.push(U[0], 0, U[1], 0, U[1], 1, U[0], 0, U[1], 1, U[0], 1);
      runLen += w.len;
      tmp.length = 0;
    }
    quads.forEach((q, i) => {
      if (!q.pos.length) return;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, adMat[i]); m.receiveShadow = true; group.add(m);
    });
  }

  // ============================================================ crowd texture (rows of spectators, Spanish and team colours)
  const crowdTex = repeatTex(new THREE.CanvasTexture((() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#3a3d44'; g.fillRect(0, 0, 256, 64);
    const cols = ['#c8102e', '#ffc400', '#f2f2f2', '#1f4fa0', '#ff8000', '#2b2b2b', '#e03c31', '#ffd84d', '#0d8a4f', '#9ec3ff', '#ff6fa5', '#8a5a2b'];
    for (let row = 0; row < 2; row++) for (let x = 2; x < 256; x += 5 + Math.random() * 3) {
      const y = 6 + row * 30 + Math.random() * 4;
      g.fillStyle = cols[Math.floor(Math.random() * cols.length)]; g.fillRect(x, y + 9, 5, 14);          // shirt
      g.fillStyle = ['#f1c6a5', '#d9a77c', '#8d5a3b', '#f5d3b8'][Math.floor(Math.random() * 4)]; g.fillRect(x + 0.8, y + 3, 3.4, 5.5);   // face
      if (Math.random() < 0.04) { g.fillStyle = '#c8102e'; g.fillRect(x, y - 6, 9, 3); g.fillStyle = '#ffc400'; g.fillRect(x, y - 3, 9, 3); g.fillStyle = '#c8102e'; g.fillRect(x, y, 9, 2); }   // a flag
    }
    return c;
  })()));
  const crowdMat = lam(0xffffff, { map: crowdTex });

  // ============================================================ grandstands (the map's outlines)
  const rect = (pts) => {                          // oriented rectangle of an outline (principal axis)
    const n = pts.length, cx = pts.reduce((a, p) => a + p[0], 0) / n, cz = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of pts) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of pts) { const u = (x - cx) * ax + (z - cz) * az, v = -(x - cx) * az + (z - cz) * ax; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    const ucx = (a0 + a1) / 2, vcx = (b0 + b1) / 2;
    return { cx: cx + ax * ucx - az * vcx, cz: cz + az * ucx + ax * vcx, ax, az, len: a1 - a0, dep: b1 - b0 };
  };
  /** the outline's edges that face the track (outward normal toward it), for walls of curved or L-shaped buildings */
  const polyArea = (pts) => 0.5 * pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  const trackEdges = (pts) => {
    const sgn = Math.sign(polyArea(pts)) || 1, out = [];
    for (let i = 0; i < pts.length; i++) {
      const A = pts[i], B = pts[(i + 1) % pts.length], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); if (len < 1.5) continue;
      const nx = (dz / len) * sgn, nz = (-dx / len) * sgn, mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;       // outward normal (area sign tells the winding)
      if (world.trackInfo(mx + nx * 8, mz + nz * 8).dist >= world.trackInfo(mx - nx * 8, mz - nz * 8).dist) continue;
      out.push({ ax: A[0], az: A[1], bx: B[0], bz: B[1], mx, mz, len, nx, nz, yaw: Math.atan2(dx, dz), face: Math.atan2(nx, nz) });
    }
    return out;
  };
  const extrude = (pts, base, h, wallMat, roofMat) => {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, base, 0); g.clearGroups();
    const m = new THREE.Mesh(g, wallMat); m.castShadow = true; m.receiveShadow = true; group.add(m);
    const rg = new THREE.ShapeGeometry(shape); rg.rotateX(-Math.PI / 2); rg.translate(0, base + h + 0.02, 0);
    const rm = new THREE.Mesh(rg, roofMat); rm.receiveShadow = true; group.add(rm);
  };
  const COVERED = new Set(['Graderia principal']);              // the main grandstand is the covered one
  const standBack = lam(0x5d646c, { map: view.detail });
  for (const s of STANDS) {
    const r = rect(s.pts); if (r.len < 6 || r.dep < 4) continue;
    if (s.pts.length > 5) {                             // a curved or irregular stand: build it on its own outline, not on a bounding rectangle
      let lo = Infinity; for (const [x, z] of s.pts) lo = Math.min(lo, gy(x, z)); lo -= 0.3;
      const H = Math.max(6, Math.min(14, r.dep * 0.16));
      extrude(s.pts, lo, H, standBack, mat.concrete);
      for (const e of trackEdges(s.pts)) {
        const hh = H * 0.62, y = lo + H - hh;
        plane(e.len - 0.4, hh, crowdMat, e.mx + e.nx * 0.1, y, e.mz + e.nz * 0.1, e.face, (e.len - 0.4) / 9);
        box(0.12, 1.1, e.len, mat.steel, e.mx + e.nx * 0.2, lo + 1.0, e.mz + e.nz * 0.2, e.yaw);
        if (COVERED.has(s.name)) box(5, 0.5, e.len + 1, mat.roof, e.mx + e.nx * 1.5, lo + H + 4, e.mz + e.nz * 1.5, e.yaw);
      }
      solidPoly(s.pts, H);
      keepOut.push({ x: r.cx, z: r.cz, r: Math.hypot(r.len, r.dep) / 2 + 4 });
      continue;
    }
    // the front faces the track: test both long sides
    const px = -r.az, pz = r.ax;                     // perpendicular to the length
    const dA = world.trackInfo(r.cx + px * r.dep, r.cz + pz * r.dep).dist, dB = world.trackInfo(r.cx - px * r.dep, r.cz - pz * r.dep).dist;
    const fx = dA < dB ? px : -px, fz = dA < dB ? pz : -pz;          // unit vector toward the track
    const yaw = Math.atan2(r.ax, r.az), faceYaw = Math.atan2(fx, fz);
    let base = Infinity; for (const [x, z] of s.pts) base = Math.min(base, gy(x, z)); base -= 0.3;
    const rows = Math.max(5, Math.min(40, Math.round(r.dep / 0.85))), rowD = r.dep / rows, rise = 0.48;
    const frontX = r.cx + fx * r.dep / 2, frontZ = r.cz + fz * r.dep / 2;
    for (let k = 0; k < rows; k++) {
      const off = (k + 0.5) * rowD, x = frontX - fx * off, z = frontZ - fz * off, top = 1.4 + (k + 1) * rise;
      box(rowD + 0.02, top, r.len, mat.concrete, x, base, z, yaw);
      plane(r.len - 0.4, 0.95, crowdMat, x + fx * (rowD / 2 - 0.12), base + top - 0.05, z + fz * (rowD / 2 - 0.12), faceYaw, (r.len - 0.4) / 9);
    }
    const topY = base + 1.4 + rows * rise;
    box(0.4, topY - base + 1.1, r.len, standBack, r.cx - fx * (r.dep / 2 + 0.2), base, r.cz - fz * (r.dep / 2 + 0.2), yaw);      // back screen (the rows' own ends make the stepped sides)
    box(0.12, 1.1, r.len, mat.steel, frontX + fx * 0.1, base + 1.4, frontZ + fz * 0.1, yaw);                                       // front rail
    if (COVERED.has(s.name)) {
      const roofY = topY + 4.5, over = r.dep * 1.15;
      const roof = box(over, 0.6, r.len + 2, mat.roof, r.cx + fx * (over - r.dep) / 2, roofY, r.cz + fz * (over - r.dep) / 2, yaw); roof.castShadow = true;
      for (let u = -r.len / 2; u <= r.len / 2 + 0.1; u += Math.max(12, r.len / Math.ceil(r.len / 16))) box(0.5, roofY - base, 0.5, mat.steel, r.cx - fx * (r.dep / 2 - 0.3) + r.ax * u, base, r.cz - fz * (r.dep / 2 - 0.3) + r.az * u, yaw);
    }
    solidPoly(s.pts, topY - base);
    keepOut.push({ x: r.cx, z: r.cz, r: Math.hypot(r.len, r.dep) / 2 + 4 });
  }

  // ============================================================ buildings (the map's outlines); the pit building and the bridge are special
  const wallMats = [lam(0xe9e6df, { map: view.detail }), lam(0xd4d7da, { map: view.detail }), lam(0xc9c2b4, { map: view.detail }), lam(0xeeeeea)];
  const roofMats = [lam(0x8a9097), lam(0x6f7a85), lam(0xa9aaa4), lam(0x9c5b45)];
  let pitBuilding = null, bridgeBuilding = null;
  for (const b of BUILDINGS) {
    const r = rect(b.pts), area = r.len * r.dep;
    if (b.name === 'Boxes') { pitBuilding = { ...b, r }; continue; }
    if (b.name === 'VIP Rooftop') { bridgeBuilding = { ...b, r }; continue; }
    let lo = Infinity, hi = -Infinity; for (const [x, z] of b.pts) { const y = gy(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const ind = b.kind === 'industrial', h = b.h ?? (ind ? 9 + (area > 4000 ? 3 : 0) : area > 900 ? 9 : area > 200 ? 6.5 : 3.5);
    const v = Math.floor(rand() * 4);
    extrude(b.pts, lo - 0.4, h + (hi - lo) + 0.4, ind ? wallMats[1] : wallMats[v === 1 ? 0 : v], ind ? roofMats[v % 2] : roofMats[v]);
    const ti = world.trackInfo(r.cx, r.cz);
    if (ti.index >= 0 && ti.dist < 220) solidPoly(b.pts, h);
    keepOut.push({ x: r.cx, z: r.cz, r: Math.hypot(r.len, r.dep) / 2 + 3 });
  }
  // the pit building: built on its mapped outline (an irregular 25-point shape, not a rectangle), garages along every face toward the pit lane
  if (pitBuilding) {
    const { r, pts } = pitBuilding;
    let base = Infinity; for (const [x, z] of pts) base = Math.min(base, gy(x, z)); base -= 0.2;
    extrude(pts, base, 14, mat.white, mat.roof);
    const facade = lam(0xffffff, { map: (() => { const t = garageFacade(1); t.wrapS = THREE.RepeatWrapping; return t; })(), ...poly(2) });
    const team = [0xc8102e, 0x00a19a, 0xff8000, 0x1e41ff, 0x2b2b2b, 0x005aff, 0xffffff, 0x229971, 0xb6babd, 0x6cd3bf];
    let tk = 0;
    for (const e of trackEdges(pts)) {
      if (e.len < 6) continue;
      const fx = e.mx + e.nx * 0.06, fz = e.mz + e.nz * 0.06;
      plane(e.len - 0.6, 4.6, facade, fx, base + 0.2, fz, e.face, (e.len - 0.6) / 6.5);                      // garage doors
      box(0.3, 8, e.len - 0.6, mat.glass, fx - e.nx * 0.05, base + 5.2, fz - e.nz * 0.05, e.yaw);              // glazed upper floors
      for (const y of [5, 9.2]) box(1.4, 0.35, e.len, mat.white, fx + e.nx * 0.6, base + y, fz + e.nz * 0.6, e.yaw);   // floor slabs / balconies
      box(7, 0.6, e.len + 1, mat.roof, e.mx + e.nx * 3.5, base + 14, e.mz + e.nz * 3.5, e.yaw);              // roof overhanging the lane side
      const n = Math.max(1, Math.floor(e.len / 14));
      for (let k = 0; k < n; k++) { const u = (k + 0.5) / n - 0.5; box(e.len / n - 1, 0.7, 0.2, lam(team[tk++ % team.length]), fx + e.nx * 0.12 + Math.sin(e.yaw) * u * e.len, base + 4.6, fz + e.nz * 0.12 + Math.cos(e.yaw) * u * e.len, e.yaw); }
    }
    solidPoly(pts, 14);
    keepOut.push({ x: r.cx, z: r.cz, r: Math.hypot(r.len, r.dep) / 2 + 6 });
    // the paddock behind: team trucks and hospitality units, on open ground 15-55 m from the building and clear of the circuit
    const inside = (x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const A = pts[i], B = pts[j]; if ((A[1] > z) !== (B[1] > z) && x < (B[0] - A[0]) * (z - A[1]) / (B[1] - A[1]) + A[0]) c = !c; } return c; };
    const edgeDist = (x, z) => { let m = 1e9; for (let i = 0; i < pts.length; i++) { const A = pts[i], B = pts[(i + 1) % pts.length], dx = B[0] - A[0], dz = B[1] - A[1], u = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - A[0] - dx * u, z - A[1] - dz * u)); } return m; };
    const yawB = Math.atan2(r.ax, r.az); let placed = 0;
    for (let gx = r.cx - r.len; gx <= r.cx + r.len && placed < 40; gx += 17) for (let gz = r.cz - r.len; gz <= r.cz + r.len && placed < 40; gz += 21) {
      const x = gx + (placed % 3) * 2, z = gz;
      if (inside(x, z) || edgeDist(x, z) < 14 || edgeDist(x, z) > 60 || world.trackInfo(x, z).dist < 45 || paintClass(x, z) === 3) continue;
      if (keepOut.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < k.r * k.r * 0.5)) continue;
      box(2.55, 4, 15, lam(team[placed % team.length]), x, gy(x, z) - 0.1, z, yawB + (placed % 2 ? Math.PI / 2 : 0));
      keepOut.push({ x, z, r: 9 }); placed++;
    }
  }
  // the hospitality bridge over the back straight: a glazed box on legs, red roof, banner across the track
  if (bridgeBuilding) {
    const { r } = bridgeBuilding;
    const ti = world.trackInfo(r.cx, r.cz), tr = T[ti.index];
    const deckY = tr.y + 6.8, yaw = Math.atan2(r.ax, r.az);
    box(r.dep, 4.6, r.len, mat.glass, r.cx, deckY, r.cz, yaw);
    box(r.dep + 0.6, 0.6, r.len + 0.6, mat.white, r.cx, deckY - 0.6, r.cz, yaw);
    box(r.dep + 2.4, 0.8, r.len + 1.2, mat.red, r.cx, deckY + 4.6, r.cz, yaw);
    const tag = repeatTex(bannerTexture('TEMPORA', { bg: '#141414', fg: '#ffffff', w: 512, h: 96 }));
    const tm = lam(0xffffff, { map: tag });
    for (const e of [-1, 1]) {                                        // banners on both faces, under the deck
      const nx = -r.az * e, nz = r.ax * e;
      plane(Math.min(r.len, 30), 2.2, tm, r.cx + nx * (r.dep / 2 + 0.35), deckY - 2.9, r.cz + nz * (r.dep / 2 + 0.35), Math.atan2(nx, nz));
    }
    for (const e of [-1, 1]) for (const f of [-1, 1]) {               // legs at the ends, beyond the walls
      const x = r.cx + r.ax * e * (r.len / 2 - 1.2) - r.az * f * (r.dep / 2 - 0.6), z = r.cz + r.az * e * (r.len / 2 - 1.2) + r.ax * f * (r.dep / 2 - 0.6);
      if (world.trackInfo(x, z).dist < tr.w / 2 + 4) continue;
      box(0.9, deckY - gy(x, z) + 0.2, 0.9, mat.grey, x, gy(x, z) - 0.2, z, yaw);
      world.addWall([[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5], [x - 0.5, z - 0.5]], { height: 4, thickness: 0.4, style: 'building' });
    }
  }
  // footbridges over the track (where the map has them)
  for (const b of BRIDGES) {
    const a = b.pts[0], c = b.pts[b.pts.length - 1], len = Math.hypot(c[0] - a[0], c[1] - a[1]) + 4;
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, yaw = Math.atan2(c[0] - a[0], c[1] - a[1]);
    const ti = world.trackInfo(mx, mz), y = (ti.index >= 0 ? T[ti.index].y : gy(mx, mz)) + 6.2;
    box(3.2, 0.5, len, mat.grey, mx, y, mz, yaw);
    for (const e of [-1, 1]) box(0.12, 1.2, len, mat.steel, mx + Math.cos(yaw) * e * 1.5, y + 0.5, mz - Math.sin(yaw) * e * 1.5, yaw);
    const ad = adMat[Math.floor(rand() * adMat.length)];
    for (const e of [-1, 1]) plane(len - 4, 1.4, ad, mx + Math.sin(yaw) * 0 + Math.cos(yaw) * e * 1.65, y - 1.4, mz - Math.sin(yaw) * e * 1.65, yaw + (e > 0 ? Math.PI / 2 : -Math.PI / 2), (len - 4) / 6);
    for (const e of [-1, 1]) { const x = mx + Math.sin(yaw) * e * (len / 2 - 1), z = mz + Math.cos(yaw) * e * (len / 2 - 1); box(1.2, y - gy(x, z) + 0.3, 1.2, mat.concrete, x, gy(x, z) - 0.2, z, yaw); }
  }

  // ============================================================ overhead banners across the track
  for (const [d, k] of [[2330, 6], [2480, 0], [3170, 2], [1430, 1], [4200, 3], [560, 8]]) {
    const yA = frame(d).y, oL = wallOffset(d, -1), oR = wallOffset(d, 1);
    const L1 = frame(d, -oL), R1 = frame(d, oR), span = oL + oR, mx = (L1.x + R1.x) / 2, mz = (L1.z + R1.z) / 2, yaw = frame(d).yaw;
    for (const p of [L1, R1]) { box(0.7, yA + 8.2 - p.y, 0.7, mat.grey, p.x, p.y - 0.2, p.z, yaw); }
    box(span + 0.6, 0.5, 0.6, mat.grey, mx, yA + 7.9, mz, yaw + Math.PI / 2);
    for (const e of [-1, 1]) plane(span - 1, 1.8, adMat[k], mx + Math.sin(yaw) * -e * 0.33, yA + 6.1, mz + Math.cos(yaw) * -e * 0.33, yaw + (e > 0 ? Math.PI : 0), (span - 1) / 9);
  }

  // ============================================================ timing tower by the start straight, big screens, TV cranes
  {
    const d = 650, off = wallOffset(d, -1) + 6, f = frame(d, -off);
    box(2.2, 26, 2.2, mat.black, f.x, f.y - 0.2, f.z, f.yaw);
    const nums = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 64; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#0e0f11'; g.fillRect(0, 0, 64, 512); g.font = 'bold 34px system-ui'; g.textAlign = 'center'; for (let i = 0; i < 10; i++) { g.fillStyle = i < 3 ? '#ffd23f' : '#f2f2f2'; g.fillText(String(i + 1), 32, 44 + i * 48); } return c; })());
    nums.colorSpace = THREE.SRGBColorSpace;
    const fy = Math.atan2(f.t.rx, f.t.rz);
    plane(1.9, 20, new THREE.MeshBasicMaterial({ map: nums }), f.x + f.t.rx * 1.12, f.y + 4, f.z + f.t.rz * 1.12, fy);
    world.addWall([[f.x - 1.2, f.z - 1.2], [f.x + 1.2, f.z - 1.2], [f.x + 1.2, f.z + 1.2], [f.x - 1.2, f.z + 1.2], [f.x - 1.2, f.z - 1.2]], { height: 6, thickness: 0.4, style: 'building' });
  }
  const screenTex = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 256; c.height = 144; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 144); gr.addColorStop(0, '#6fa8dc'); gr.addColorStop(0.55, '#a9c9e8'); gr.addColorStop(0.56, '#4a4d52'); gr.addColorStop(1, '#2f3134'); g.fillStyle = gr; g.fillRect(0, 0, 256, 144); g.fillStyle = '#1f4fa0'; g.fillRect(96, 70, 64, 30); g.fillStyle = '#111'; g.fillRect(90, 96, 76, 10); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 124, 256, 20); g.fillStyle = '#fff'; g.font = 'bold 14px system-ui'; g.fillText('LAP 8  P1  1:14.002', 8, 138); return c; })());
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });
  for (const [d, side] of [[C['Turn 1'] + 40, -1], [C['Turn 5'] + 30, 1], [C['Turn 10'] - 40, 1], [C['Turn 13'] + 20, -1], [2880, -1]]) {
    const off = wallOffset(d, side) + 7, f = frame(d, side * off), face = Math.atan2(-side * f.t.rx, -side * f.t.rz);
    if (!world.trackInfo(f.x, f.z) || keepOut.some((k) => (k.x - f.x) ** 2 + (k.z - f.z) ** 2 < k.r * k.r * 0.4)) continue;
    for (const e of [-1, 1]) box(0.4, 7, 0.4, mat.steel, f.x + Math.cos(face) * e * 4.6, f.y - 0.2, f.z - Math.sin(face) * e * 4.6, face);
    box(10, 5.8, 0.6, mat.black, f.x, f.y + 6.8, f.z, face);
    plane(9.4, 5.2, screenMat, f.x + Math.sin(face) * 0.32, f.y + 7.1, f.z + Math.cos(face) * 0.32, face);
  }
  for (const [d, side] of [[C['Turn 13'] - 10, 1], [C['Turn 9'] + 40, -1], [C['Turn 5'] - 20, -1]]) {
    const off = wallOffset(d, side) + 5, f = frame(d, side * off);
    box(1.6, 1.2, 1.6, mat.orange, f.x, f.y - 0.1, f.z);
    const arm = box(0.5, 0.5, 18, lam(0xffb300), f.x, f.y + 1.2, f.z, f.yaw + side * 0.9); arm.rotation.x = -0.75; arm.castShadow = true;
  }

  // ============================================================ distance boards and marshal posts
  const boardTex = (n) => { const t = bannerTexture(String(n), { bg: '#f4f4f0', fg: '#111', w: 128, h: 96 }); t.colorSpace = THREE.SRGBColorSpace; return lam(0xffffff, { map: t }); };
  const boards = { 150: boardTex(150), 100: boardTex(100), 50: boardTex(50) };
  for (const key of ['Turn 1', 'Turn 4', 'Turn 5', 'Turn 10', 'Turn 13']) {
    for (const m of [150, 100, 50]) for (const side of [-1, 1]) {
      const d = C[key] - m - 40, f = frame(d, side * (hw(d) + 2.4));
      if (world.trackInfo(f.x, f.z).dist < hw(d) + 1.5) continue;
      plane(1.25, 0.9, boards[m], f.x, f.y + 0.4, f.z, Math.atan2(f.t.tx, f.t.tz) + Math.PI);
      box(0.08, 0.5, 0.08, mat.steel, f.x, f.y - 0.1, f.z, f.yaw);
    }
  }
  for (const key of Object.keys(C)) {
    const side = map.outside(world, C[key]), d = C[key] + 25, f = frame(d, side * (wallOffset(d, side) + 2.5));
    if (keepOut.some((k) => (k.x - f.x) ** 2 + (k.z - f.z) ** 2 < k.r * k.r)) continue;
    box(2.4, 2.4, 2, mat.white, f.x, f.y - 0.1, f.z, f.yaw); box(2.8, 0.25, 2.4, mat.orange, f.x, f.y + 2.3, f.z, f.yaw);
  }

  // ============================================================ spectators on the grass banks behind the fences
  {
    const body = new THREE.BoxGeometry(0.5, 0.85, 0.32); body.translate(0, 0.95, 0);
    const legs = new THREE.BoxGeometry(0.42, 0.55, 0.26); legs.translate(0, 0.27, 0);
    const head = new THREE.SphereGeometry(0.15, 6, 4); head.translate(0, 1.55, 0);
    const geo = mergeParts([{ geo: body, color: 0xffffff }, { geo: legs, color: 0x34363c }, { geo: head, color: 0xe0b08a }]);
    const shirts = [0xc8102e, 0xffc400, 0xf2f2f2, 0x1f4fa0, 0xff8000, 0x2b2b2b, 0x0d8a4f, 0xff6fa5], spots = [];
    const banks = [[1560, 1780, -1], [2040, 2200, 1], [2470, 2620, 1], [2700, 2960, -1], [3540, 3700, 1], [1180, 1420, -1]];
    for (const [a, b, side] of banks) for (let d = a; d < b; d += 1.1) {
      const o = wallOffset(d, side) + 1.5 + rand() * 9, f = frame(d, side * o);
      if (paintClass(f.x, f.z) !== 0 || rand() < 0.35) continue;
      if (keepOut.some((k) => (k.x - f.x) ** 2 + (k.z - f.z) ** 2 < k.r * k.r)) continue;
      spots.push([f.x, f.y, f.z, Math.atan2(-side * f.t.rx, -side * f.t.rz) + (rand() - 0.5) * 0.8]);
    }
    const im = new THREE.InstancedMesh(geo, lam(0xffffff, { vertexColors: true }), Math.max(1, spots.length)), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    spots.forEach(([x, y, z, r], i) => { q.setFromAxisAngle(up, r); m4.compose(new THREE.Vector3(x, y - 0.05, z), q, new THREE.Vector3(1, 0.9 + rand() * 0.2, 1)); im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex(shirts[Math.floor(rand() * shirts.length)])); });
    im.count = spots.length; group.add(im);
  }

  // ============================================================ car parks, full on race day
  {
    const parts = [{ geo: (() => { const g = new THREE.BoxGeometry(1.8, 0.7, 4.3); g.translate(0, 0.55, 0); return g; })(), color: 0xffffff }, { geo: (() => { const g = new THREE.BoxGeometry(1.6, 0.55, 2.2); g.translate(0, 1.15, -0.2); return g; })(), color: 0x9fb4c8 }];
    const geo = mergeParts(parts), cars = [];
    for (const p of PARKING) {
      const r = rect(p); if (r.len * r.dep < 150) continue;
      const inside = (x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
      for (let u = -r.len / 2 + 2; u < r.len / 2 - 2; u += 2.7) for (let v = -r.dep / 2 + 3; v < r.dep / 2 - 3; v += 6.5) {
        const x = r.cx + r.ax * u - r.az * v, z = r.cz + r.az * u + r.ax * v;
        if (!inside(x, z) || rand() < 0.38 || world.trackInfo(x, z).dist < 20) continue;
        cars.push([x, z, Math.atan2(-r.az, r.ax) + (rand() < 0.5 ? 0 : Math.PI)]);
        if (cars.length > 2600) break;
      }
    }
    const paints = [0xf2f2f2, 0x1c1c1c, 0x8b8f96, 0xb3b7bd, 0x24364f, 0x8c1c1c, 0x2f5d8a, 0xe7e1d3, 0x3b4a3b];
    const im = new THREE.InstancedMesh(geo, lam(0xffffff, { vertexColors: true }), Math.max(1, cars.length)), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    cars.forEach(([x, z, r], i) => { q.setFromAxisAngle(up, r); m4.compose(new THREE.Vector3(x, gy(x, z) - 0.05, z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex(paints[Math.floor(rand() * paints.length)])); });
    im.count = cars.length; im.castShadow = false; group.add(im);
  }

  // ============================================================ countryside beyond the mapped ground: a skirt from the terrain's edge out to the hills
  {
    const H = world.half - 1, step = 30, edge = [];
    for (let s = -H; s < H; s += step) edge.push([s, -H]);
    for (let s = -H; s < H; s += step) edge.push([H, s]);
    for (let s = H; s > -H; s -= step) edge.push([s, H]);
    for (let s = H; s > -H; s -= step) edge.push([-H, s]);
    const pos = [], col = [], idxs = [], green = new THREE.Color(0x4f6a35), far = new THREE.Color(0x6f7f5e), RINGS = [1, 1.35, 1.9, 2.9];
    edge.forEach(([x, z]) => {
      const y0 = gy(x, z) - 0.3;
      RINGS.forEach((k, ri) => {
        const t = ri / (RINGS.length - 1), y = y0 * (1 - t) + (-25 + 30 * Math.sin(x * 0.004) * Math.cos(z * 0.003)) * t - ri * 2;
        pos.push(x * k, y, z * k); const c = green.clone().lerp(far, t); col.push(c.r, c.g, c.b);
      });
    });
    const R = RINGS.length, E = edge.length;
    for (let i = 0; i < E; i++) { const a = i * R, b = ((i + 1) % E) * R; for (let r = 0; r < R - 1; r++) idxs.push(a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idxs); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.receiveShadow = true; m.userData.noBatch = true; scene.add(m);
  }

  // ============================================================ the hills of the valley on the horizon (no fog, a hazy blue)
  {
    const R = 2600, n = 360, pos = [], col = [], hz = new THREE.Color(0x8b9db0), top = new THREE.Color(0x6c8197);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R;
      // higher to the north-east (Montseny) and the south (Collserola), low to the west
      const h = 110 + 300 * Math.max(0, Math.cos(a + 0.9)) ** 2 + 150 * Math.max(0, Math.sin(a)) ** 3 + 60 * Math.sin(a * 7.3) ** 2 + 30 * Math.sin(a * 17.1 + 1) ** 2 + 14 * Math.sin(a * 43 + 2) ** 2 + 8 * Math.sin(a * 97) ** 2;
      pos.push(x, -60, z, x, h, z); col.push(hz.r, hz.g, hz.b, top.r, top.g, top.b);
    }
    const idxs = []; for (let i = 0; i < n; i++) { const a = i * 2; idxs.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idxs);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); m.userData.noBatch = true; m.renderOrder = -1; scene.add(m);
  }

  // ============================================================ trees: the mapped woods (stone pines, Aleppo pines, holm oaks), scrub and tree rows
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const stonePine = (seed, h) => {              // umbrella pine: a bare trunk and a flat, wide crown
    const r = rng(seed), parts = [];
    const trunk = new THREE.CylinderGeometry(0.22, 0.38, h * 0.72, 6); trunk.translate(0, h * 0.36 - 0.3, 0); parts.push({ geo: trunk, color: 0x6b4f3a });
    for (let i = 0; i < 4; i++) { const g = new THREE.IcosahedronGeometry(1, 0); const a = r() * 6.28, dd = r() * 2.2, s = 2.6 + r() * 1.4; parts.push({ geo: g, color: new THREE.Color(0x3d5f2c).offsetHSL(0, 0, (r() - 0.5) * 0.06), matrix: new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * dd, h * 0.8 + r() * 0.8, Math.sin(a) * dd), new THREE.Quaternion(), new THREE.Vector3(s, s * 0.42, s)) }); }
    return mergeParts(parts);
  };
  const VARIANTS = [
    { geo: stonePine(3, 11), far: farTree(3, { h: 11, crown: 4.2, leaf: 0x3d5f2c, bark: 0x6b4f3a }), w: 30 },
    { geo: stonePine(9, 14), far: farTree(9, { h: 14, crown: 4.6, leaf: 0x37592a, bark: 0x6b4f3a }), w: 22 },
    { geo: pineTree(5, { h: 12 }), far: farTree(5, { h: 12, crown: 2.8, leaf: 0x3c5f33 }), w: 16 },                           // Aleppo pine
    { geo: broadleafTree(17, { h: 8, crown: 3.6, leaf: 0x4b6a35 }), far: farTree(17, { h: 8, crown: 3.6, leaf: 0x4b6a35 }), w: 20 },   // holm oak
    { geo: broadleafTree(29, { h: 5, crown: 2.4, leaf: 0x5b7240 }), far: farTree(29, { h: 5, crown: 2.4, leaf: 0x5b7240 }), w: 12 },   // scrub
  ];
  const TILE = 220, wsum = VARIANTS.reduce((a, v) => a + v.w, 0);
  const pick = (scrub) => { if (scrub) return rand() < 0.6 ? 4 : 3; let r = rand() * wsum; for (let i = 0; i < VARIANTS.length; i++) { r -= VARIANTS[i].w; if (r <= 0) return i; } return 0; };
  const tiles = new Map(); let placed = 0;
  const add = (x, z, vi) => {
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, VARIANTS.map(() => []));
    tiles.get(key)[vi].push([x, z, 0.75 + rand() * 0.5, rand() * 6.28]); placed++;
  };
  const clear = (x, z, r) => { const ti = world.trackInfo(x, z); if (ti.index >= 0 && ti.dist < T[ti.index].w / 2 + r) return false; return !keepOut.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < k.r * k.r); };
  for (let tries = 0; tries < 260000 && placed < 9000; tries++) {
    const x = (rand() * 2 - 1) * (world.half - 12), z = (rand() * 2 - 1) * (world.half - 12), c = paintClass(x, z);
    if (c !== 3 && c !== 4) continue;
    if (c === 4 && rand() < 0.55) continue;
    if (!clear(x, z, 26)) continue;
    add(x, z, pick(c === 4));
  }
  for (const row of TREE_ROWS) for (let i = 0; i < row.length - 1; i++) {
    const a = row[i], b = row[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0; t < l; t += 7) { const x = a[0] + (b[0] - a[0]) * t / l, z = a[1] + (b[1] - a[1]) * t / l; if (clear(x, z, 14)) add(x, z, rand() < 0.6 ? 0 : 3); }
  }
  const trees = new TreeTiles(group, 260, 360), tint = new THREE.Color();
  view.updaters.push((camera) => trees.update(camera));
  for (const [key, lists] of tiles) {
    const [tx, tz] = key.split(',').map(Number), cx = (tx + 0.5) * TILE, cz = (tz + 0.5) * TILE;
    const near = new THREE.Group(), far = new THREE.Group();
    lists.forEach((list, vi) => {
      if (!list.length) return;
      const hi = new THREE.InstancedMesh(VARIANTS[vi].geo, trees.near, list.length), lo = new THREE.InstancedMesh(VARIANTS[vi].far, trees.far, list.length);
      list.forEach(([x, z, s, r], i) => {
        q.setFromAxisAngle(up, r); m4.compose(V.set(x - cx, gy(x, z) - 0.15, z - cz), q, S.set(s, s * (0.9 + rand() * 0.25), s));
        hi.setMatrixAt(i, m4); lo.setMatrixAt(i, m4); const c = tint.setHSL(0, 0, 0.85 + rand() * 0.25); hi.setColorAt(i, c); lo.setColorAt(i, c);
      });
      hi.computeBoundingSphere(); lo.computeBoundingSphere(); hi.castShadow = true; hi.receiveShadow = true;
      near.add(hi); far.add(lo);
    });
    trees.add(cx, cz, TILE, near, far);
  }
  return { trees: placed };
}
