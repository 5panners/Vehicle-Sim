// Deluxe buildings: textured walls and roofs, and the details that make the plain blocks read as real trackside
// architecture (frames, shutters, signs, rails, stairs, roof plant, trucks), plus big hoardings round the lap.
import * as THREE from 'three';
import { rng } from '../../world/noise.js';
import { adMaterial, BRANDS } from './ads.js';

// ---------------------------------------------------------------- textures, projected from world space so they never stretch
function canvas(draw, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const speckle = (g, s, n, a, rand) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${a})`; g.fillRect(rand() * s, rand() * s, 2, 2); } };
const DRAW = {
  brick: (g, s) => {                                          // 2 m tile: 8 courses of blocks with recessed mortar
    const r = rng(3); g.fillStyle = '#b9b4ab'; g.fillRect(0, 0, s, s);
    for (let row = 0; row < 8; row++) for (let k = -1; k < 5; k++) {
      const x = k * 64 + (row % 2) * 32, y = row * 32, v = 218 + r() * 37;
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 2, y + 2, 60, 28);
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x + 2, y + 2, 60, 3); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 2, y + 27, 60, 3);
    }
    speckle(g, s, 2600, 0.12, r);
  },
  metal: (g, s) => {                                          // corrugated sheeting with seams and screws
    const r = rng(5);
    for (let x = 0; x < s; x++) { const v = 205 + 50 * Math.sin((x / 32) * Math.PI * 2); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, s); }
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, s, 3); g.fillRect(0, 128, s, 2);
    for (let x = 8; x < s; x += 32) for (const y of [10, 138]) { g.fillStyle = '#555'; g.fillRect(x, y, 4, 4); }
    speckle(g, s, 900, 0.1, r);
  },
  panel: (g, s) => {                                          // composite cladding panels
    const r = rng(7); g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, s, s);
    for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
      const gr = g.createLinearGradient(x, y, x + 128, y + 128); gr.addColorStop(0, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(0,0,0,0.08)'); g.fillStyle = gr; g.fillRect(x, y, 128, 128);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, 126, 126);
      g.fillStyle = '#777'; for (const [u, v] of [[8, 8], [117, 8], [8, 117], [117, 117]]) g.fillRect(x + u, y + v, 3, 3);
    }
    speckle(g, s, 700, 0.06, r);
  },
  shutter: (g, s) => { for (let y = 0; y < s; y += 16) { const gr = g.createLinearGradient(0, y, 0, y + 16); gr.addColorStop(0, '#fafafa'); gr.addColorStop(0.7, '#b9bec4'); gr.addColorStop(1, '#5d6268'); g.fillStyle = gr; g.fillRect(0, y, s, 16); } },
  glass: (g, s) => {                                          // framed windows with a sky reflection
    const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, '#9fd2f5'); gr.addColorStop(0.45, '#3d6f98'); gr.addColorStop(1, '#16304a'); g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.moveTo(20, 0); g.lineTo(100, 0); g.lineTo(20, s); g.lineTo(-60, s); g.fill();
    g.fillStyle = '#e9edf1'; for (let x = 0; x <= s; x += 128) g.fillRect(x - 4, 0, 8, s); g.fillRect(0, 0, s, 8); g.fillRect(0, s - 8, s, 8);
  },
};
const TEX = {};
export function surfaced(color, kind, metres = 2, extra = {}) {
  const map = TEX[kind] || (TEX[kind] = canvas(DRAW[kind]));
  const m = new THREE.MeshLambertMaterial({ color, map, ...extra });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      {
        vec3 wp = (modelMatrix*vec4(transformed,1.0)).xyz; vec3 wn = normalize(mat3(modelMatrix)*objectNormal);
        vec2 q = abs(wn.y) > 0.6 ? wp.xz : vec2(dot(wp.xz, normalize(vec2(wn.z, -wn.x) + 1e-5)), wp.y);
        #ifdef USE_MAP
          vMapUv = q / ${metres.toFixed(3)};
        #endif
      }`);
  };
  m.customProgramCacheKey = () => `surfaced-${metres}`;
  return m;
}

// ---------------------------------------------------------------- parts
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const PLANE = new THREE.PlaneGeometry(1, 1);

/** a local frame facing `yaw`: x across the front, y up from the base, z out towards the viewer */
function local(group, x, y, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const put = (geo, mat, lx, ly, lz, sx, sy, sz, cast = false) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x + lx * c + lz * s, y + ly, z - lx * s + lz * c); o.rotation.order = 'YXZ'; o.rotation.y = yaw; o.scale.set(sx, sy, sz);
    o.castShadow = cast; o.receiveShadow = true; group.add(o); return o;
  };
  return {
    box: (w, h, d, mat, lx, ly, lz, cast = Math.max(w, h) > 2) => put(BOX, mat, lx, ly, lz, w, h, d, cast),
    cyl: (r, h, mat, lx, ly, lz) => put(CYL, mat, lx, ly, lz, r * 2, h, r * 2),
    wheel: (r, w, mat, lx, ly, lz) => { const o = put(CYL, mat, lx, ly, lz, r * 2, w, r * 2); o.rotation.z = Math.PI / 2; return o; },
    face: (w, h, mat, lx, ly, lz, turn = 0) => { const o = put(PLANE, mat, lx, ly, lz, w, h, 1); o.rotation.y = yaw + turn; return o; },
    strut: (mat, a, b, t = 0.08) => {                         // a bar between two local points
      const at = (p) => new THREE.Vector3(x + p[0] * c + p[2] * s, y + p[1], z - p[0] * s + p[2] * c), A = at(a), B = at(b);
      const o = new THREE.Mesh(BOX, mat); o.position.copy(A).add(B).multiplyScalar(0.5); o.scale.set(t, t, A.distanceTo(B)); o.lookAt(B); group.add(o); return o;
    },
  };
}

export function buildBuildings(view, group) {
  const site = view.site; if (!site) return;
  const lam = (c, extra) => new THREE.MeshLambertMaterial({ color: c, ...extra });
  const M = {
    trim: lam(0x2c3a52), white: lam(0xf2f0ea), red: lam(0xc8473b), yellow: lam(0xe6b23a), black: lam(0x17191d), tyre: lam(0x22252a),
    steel: new THREE.MeshStandardMaterial({ color: 0xc3cad1, metalness: 0.7, roughness: 0.35 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff2cc }),
    shutter: surfaced(0xc9d2da, 'shutter', 1), glass: surfaced(0xffffff, 'glass', 2.2, { emissive: 0x12283c }),
    plant: surfaced(0xd0d4d8, 'metal', 1), cladding: surfaced(0xe8e4da, 'panel', 2.4), brick: surfaced(0xd9a47c, 'brick', 2),
  };
  const rand = rng(404);

  // ---- pit garages
  site.garages.forEach((g, k) => {
    const L = local(group, g.x, g.y, g.z, g.yaw), w = g.len, hw = w / 2, D = g.depth;
    for (const sx of [-1, 1]) { L.box(0.34, 3.5, 0.34, M.trim, sx * (hw - 0.05), 1.75, 0.1); L.box(0.46, 0.35, 0.46, M.yellow, sx * (hw - 0.05), 0.18, 0.1); }
    // parapet, roof edge and the sponsor sign over the door
    L.box(w + 0.3, 0.16, 0.5, M.trim, 0, 3.5, 0.2);
    L.box(w - 0.6, 0.86, 0.14, M.black, 0, 4.1, 0.25); L.face(w - 0.76, 0.74, adMaterial(k), 0, 4.1, 0.33);
    for (const sx of [-1, 1]) L.box(0.1, 0.55, 0.1, M.steel, sx * (hw - 0.8), 3.7, 0.2);
    if (g.open) {
      L.box(w - 0.7, 0.28, 0.34, M.shutter, 0, 2.9, 0.05);                      // the rolled-up door
      for (const sx of [-1, 1]) L.box(0.1, 2.8, 0.12, M.steel, sx * (hw - 0.32), 1.45, 0.08);
    } else {
      L.box(w - 1.2, 2.55, 0.1, M.shutter, 0, 1.3, 0.1);
      L.box(w - 0.9, 0.14, 0.2, M.steel, 0, 2.66, 0.12); L.box(0.3, 0.08, 0.16, M.black, 0, 0.55, 0.18);
      for (const sx of [-1, 1]) L.box(0.14, 2.7, 0.16, M.trim, sx * (hw - 0.54), 1.35, 0.12);
      L.box(1.5, 0.55, 0.06, M.glass, 0, 3.08, 0.12);
    }
    // wall lamps, awning stays, downpipe, extinguisher
    for (const sx of [-0.3, 0.3]) { L.box(0.28, 0.1, 0.22, M.black, sx * w, 3.28, 0.2); L.box(0.2, 0.04, 0.14, M.lamp, sx * w, 3.21, 0.22); }
    L.cyl(0.07, 3.4, M.steel, -hw + 0.26, 1.7, 0.18); L.cyl(0.11, 0.55, M.red, hw - 0.34, 0.6, 0.3);
    // roof plant
    const roofY = 3.7, rz = -D / 2;
    if (k % 3 === 0) { L.box(1.5, 0.7, 1.1, M.plant, -1, roofY + 0.35, rz); L.cyl(0.32, 0.08, M.black, -1.35, roofY + 0.73, rz); L.cyl(0.32, 0.08, M.black, -0.65, roofY + 0.73, rz); }
    else if (k % 3 === 1) { L.box(2.4, 0.12, 1.5, M.glass, 0.4, roofY + 0.3, rz); L.cyl(0.2, 0.7, M.steel, -1.8, roofY + 0.35, rz - 1); }
    else { L.cyl(0.04, 2.4, M.steel, 1.5, roofY + 1.2, rz - 1.2); L.box(0.7, 0.04, 0.04, M.steel, 1.5, roofY + 2.2, rz - 1.2); L.box(1.1, 0.5, 0.8, M.plant, -0.8, roofY + 0.25, rz + 0.8); }
    // gear outside: tyre stacks and a tool trolley
    for (let n = 0; n < 4; n++) L.cyl(0.3, 0.2, M.tyre, hw - 0.75, 0.12 + n * 0.22, 0.75);
    if (k % 2) { L.box(1.0, 0.75, 0.5, M.red, -hw + 1.1, 0.55, 0.65); for (let n = 0; n < 3; n++) L.box(0.86, 0.04, 0.02, M.steel, -hw + 1.1, 0.35 + n * 0.2, 0.91); L.box(1.08, 0.06, 0.58, M.steel, -hw + 1.1, 0.96, 0.65); }
    // back of the block: windows and a door facing the paddock
    for (const sx of [-0.25, 0.25]) { L.box(1.5, 0.9, 0.08, M.glass, sx * w, 2.2, -D - 0.32); L.box(1.7, 0.1, 0.2, M.white, sx * w, 1.7, -D - 0.34); }
    L.box(1.0, 2.1, 0.08, M.trim, 0, 1.05, -D - 0.32);
  });

  // ---- race control tower
  if (site.tower) {
    const t = site.tower, L = local(group, t.x, t.y, t.z, t.yaw), W = 6, D = 7;
    for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) L.box(0.42, 12.2, 0.42, M.trim, x, 6.1, z);
    for (const [y, h] of [[2.2, 1.3], [5.2, 1.3]]) { L.box(W - 0.9, h, 0.08, M.glass, 0, y, D / 2 + 0.06); for (const sx of [-1, 1]) { const o = L.box(0.08, h, D - 1.4, M.glass, sx * (W / 2 + 0.06), y, 0); o.castShadow = false; } L.box(W - 0.7, 0.1, 0.3, M.white, 0, y - h / 2 - 0.08, D / 2 + 0.15); }
    // balcony with rail round the glazed control room
    L.box(W + 2.2, 0.18, D + 2.2, M.white, 0, 8.95, 0, true);
    for (const z of [-(D / 2 + 1.05), D / 2 + 1.05]) { L.box(W + 2.2, 0.07, 0.07, M.steel, 0, 10.0, z); for (let x = -W / 2 - 1; x <= W / 2 + 1; x += 1) L.box(0.05, 1, 0.05, M.steel, x, 9.5, z); }
    for (const x of [-(W / 2 + 1.05), W / 2 + 1.05]) { L.box(0.07, 0.07, D + 2.1, M.steel, x, 10.0, 0); for (let z = -D / 2 - 1; z <= D / 2 + 1; z += 1) L.box(0.05, 1, 0.05, M.steel, x, 9.5, z); }
    L.box(W + 1.4, 0.22, D + 1.4, M.red, 0, 12.55, 0, true);
    for (const sz of [-1, 1]) L.box(W + 0.3, 2.1, 0.1, M.glass, 0, 10.9, sz * (D / 2 + 0.34), false);   // control-room glazing
    for (const sx of [-1, 1]) L.box(0.1, 2.1, D + 0.3, M.glass, sx * (W / 2 + 0.34), 10.9, 0, false);
    // big screen, door, outside stairs
    L.box(W - 0.4, 2.0, 0.2, M.black, 0, 7.55, D / 2 + 0.12); L.face(W - 0.7, 1.75, adMaterial(0, true), 0, 7.55, D / 2 + 0.23);
    L.box(1.2, 2.1, 0.1, M.trim, -1.8, 1.05, D / 2 + 0.06);
    for (let n = 0; n < 18; n++) L.box(1.1, 0.08, 0.34, M.steel, W / 2 + 0.75, 0.3 + n * 0.48, D / 2 - 0.2 - n * 0.32);
    L.strut(M.steel, [W / 2 + 1.3, 1.3, D / 2 - 0.2], [W / 2 + 1.3, 9.9, D / 2 - 5.9], 0.07);
    // masts and dishes
    L.cyl(0.05, 3.6, M.steel, -1.6, 14.4, -2); L.cyl(0.04, 2.4, M.steel, 1.8, 13.8, -2.4); L.box(1.2, 0.05, 0.05, M.steel, -1.6, 15.6, -2);
    L.cyl(0.65, 0.1, M.white, 1.2, 13.2, 1.4).rotation.x = 1.1; L.box(1.8, 0.8, 1.4, M.plant, -1.2, 13.05, 1.2);
  }

  // ---- grandstands: back wall, trusses, rails, aisles, flags and a sponsor fascia
  site.stands.forEach((s, k) => {
    const L = local(group, s.x, s.y, s.z, s.yaw), w = s.len, D = s.rows * 0.9, top = 0.5 + s.rows * 0.45, rH = s.rH;
    L.box(w, top + 0.9, 0.16, M.cladding, 0, (top + 0.9) / 2, -D - 0.1, true);
    for (let x = -w / 2 + 0.6; x < w / 2; x += 2.4) {
      L.box(0.18, rH, 0.14, M.trim, x, rH / 2, -D - 0.22);
      L.strut(M.steel, [x, rH - 1.4, -D], [x, rH - 0.08, -D * 0.42], 0.09);   // roof brace
      L.strut(M.steel, [x, rH - 0.12, -D - 0.1], [x, rH - 0.12, 0.7], 0.12);  // rafter
      L.box(1.1, 0.7, 0.06, M.glass, x + 1.2 < w / 2 ? x + 1.2 : x - 1.2, 1.4, -D - 0.2);
    }
    L.box(w, 0.09, 0.09, M.steel, 0, 1.55, 0.18); L.box(w, 0.06, 0.06, M.steel, 0, 1.15, 0.18);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 8) L.box(0.07, 1.1, 0.07, M.steel, x, 1.05, 0.18);
    const boards = Math.max(1, Math.round(w / 4.4)), bw = w / boards;
    L.box(w, 0.9, 0.1, M.black, 0, rH - 0.45, 0.78);                              // the roof edge carries the sponsors
    for (let i = 0; i < boards; i++) L.face(bw - 0.12, 0.78, adMaterial(k * 3 + i), -w / 2 + (i + 0.5) * bw, rH - 0.45, 0.84);
    for (const x of [-w / 2, w / 2]) for (let r = 0; r < s.rows; r++) L.box(0.7, 0.14, 0.9, M.yellow, x * (1 - 0.9 / w), 0.5 + (r + 1) * 0.45 + 0.07, -(r + 0.5) * 0.9, false);
    for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) { L.cyl(0.04, 1.6, M.steel, x, rH + 0.9, -D / 2); L.box(0.9, 0.5, 0.03, k % 2 ? M.yellow : M.red, x + 0.47, rH + 1.45, -D / 2, false); }
  });

  buildGantry(view, group, M);

  // ---- paddock marquees: poles, serving counter, sign, stacked crates
  const stripes = (c) => { const m = lam(0xffffff, { map: canvas((g, s) => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f1ece0' : c; g.fillRect(i * s / 16, 0, s / 16 + 1, s); } g.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 0; i < 4; i++) g.fillRect(i * s / 4, 0, 3, s); }) }); return m; };
  const canopy = ['#c8473b', '#2c5f9e', '#d99a26', '#2f7d4a'].map(stripes), roofGeo = new THREE.ConeGeometry(4.46, 2.44, 4, 1, true);
  site.tents.forEach((t, k) => {
    const L = local(group, t.x, t.y, t.z, t.yaw);
    const roof = new THREE.Mesh(roofGeo, canopy[k % canopy.length]); roof.position.set(t.x, t.y + 3.62, t.z); roof.rotation.y = t.yaw - Math.PI / 2 + Math.PI / 4; roof.scale.set(1.01, 1.01, 1.19); group.add(roof);
    L.cyl(0.04, 1.1, M.steel, 0, 5.2, 0); L.box(0.7, 0.4, 0.03, M.yellow, 0.37, 5.5, 0, false);
    for (const x of [-3.1, 3.1]) for (const z of [-2.6, 3.2]) L.cyl(0.05, 2.5, M.steel, x, 1.25, z);
    L.box(5.4, 0.16, 0.7, M.white, 0, 1.05, 2.85); L.box(5.2, 0.95, 0.12, adMaterial(k + 2), 0, 0.5, 3.1);
    L.box(3.6, 0.7, 0.08, M.black, 0, 2.05, 2.56); L.face(3.45, 0.6, adMaterial(k + 4), 0, 2.05, 2.62);
    for (let n = 0; n < 3; n++) L.box(0.6, 0.45, 0.6, n % 2 ? M.yellow : M.red, 3.6, 0.23 + n * 0.46, 1.6 - (n % 2) * 0.12);
    L.cyl(0.35, 0.95, M.trim, -3.6, 0.48, 1.8);
  });

  // ---- transporters in place of the plain vans
  site.vans.forEach((v, k) => {
    const L = local(group, v.x, v.y, v.z, v.yaw), body = [M.red, M.trim, M.yellow, M.white][k % 4];
    L.box(4.8, 2.2, 2.4, M.cladding, -0.8, 2.05, 0, true);
    L.face(4.4, 1.5, adMaterial(k + 1, true), -0.8, 2.1, 1.22); L.face(4.4, 1.5, adMaterial(k + 5, true), -0.8, 2.1, -1.22, Math.PI);
    L.box(1.7, 1.9, 2.3, body, 2.55, 1.6, 0, true); L.box(0.9, 0.8, 2.34, M.glass, 3.0, 2.0, 0);
    L.box(6.8, 0.25, 2.0, M.black, 0, 0.85, 0); L.box(0.12, 0.3, 2.2, M.steel, 3.45, 0.9, 0);
    for (const x of [-2.4, -1.4, 2.5]) for (const z of [-1.05, 1.05]) { const o = L.wheel(0.46, 0.34, M.tyre, x, 0.46, z); o.rotation.set(Math.PI / 2, v.yaw, 0); L.cyl(0.2, 0.04, M.steel, x, 0.46, z + Math.sign(z) * 0.19).rotation.set(Math.PI / 2, v.yaw, 0); }
  });
}

/** the start gantry: sponsor wraps on the legs, a lattice truss and a row of boards over the beam */
function buildGantry(view, group, M) {
  const { world } = view, t = world.track[0], W = t.w;
  const L = local(group, t.x, world.heightAtGrid(t.x, t.z), t.z, Math.atan2(-t.tx, -t.tz));   // faces the grid
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 3);
    L.box(1.2, 0.7, 1.2, M.black, x, 0.35, 0);
    L.box(0.9, 2.6, 0.7, M.black, x, 3.0, 0);
    const side = L.face(2.5, 0.8, adMaterial(s > 0 ? 1 : 4), x, 3.0, 0.37); side.rotation.z = Math.PI / 2;
  }
  const half = W / 2 + 3.25;
  L.box(half * 2, 0.12, 0.12, M.steel, 0, 8.7, 0);
  for (let x = -half; x < half - 0.5; x += 1.3) { L.strut(M.steel, [x, 7.65, 0], [x + 0.65, 8.7, 0], 0.07); L.strut(M.steel, [x + 0.65, 8.7, 0], [x + 1.3, 7.65, 0], 0.07); }
  for (const [x, i] of [[-4.4, 0], [0, 2], [4.4, 6]]) { L.box(3.9, 1.0, 0.14, M.black, x, 9.3, 0); L.face(3.75, 0.88, adMaterial(i), x, 9.3, 0.09); L.face(3.75, 0.88, adMaterial(i + 1), x, 9.3, -0.09, Math.PI); }
}

/** big hoardings on legs round the outside of the lap, turned to face the drivers coming towards them */
export function buildBillboards(view, group) {
  const { world } = view, map = world.map, T = world.track, N = T.length, L = map.length;
  const idx = (d) => Math.round((((d % L) + L) % L) * N / L) % N;
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d97a1, metalness: 0.7, roughness: 0.4 });
  const frame = new THREE.MeshLambertMaterial({ color: 0x1b2230 }), lamp = new THREE.MeshBasicMaterial({ color: 0xfff2cc });
  const placed = [], keepOut = view.keepOut || (view.keepOut = []);
  const clear = (x, z) => world.trackInfo(x, z).dist > 12 && Math.abs(x) < world.half - 8 && Math.abs(z) < world.half - 8
    && !keepOut.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r + 3) ** 2) && !placed.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < 28 * 28);
  let n = 0;
  const corners = Object.values(map.corners);
  for (const d of [...corners.map((c) => c - 6), ...corners.map((c) => c - 38), 150, 250, 330, 450, 540, 620]) {
    if (n >= BRANDS.length) break;
    const here = T[idx(d)], pref = map.outside(world, d + 10);
    let spot = null;
    for (const side of [pref, -pref]) for (const off of [14, 18, 24]) {
      const x = here.x + here.rx * off * side, z = here.z + here.rz * off * side;
      if (!spot && clear(x, z)) spot = { x, z };
    }
    if (!spot) continue;
    const from = T[idx(d - 28)], yaw = Math.atan2(from.x - spot.x, from.z - spot.z), y = world.heightAtGrid(spot.x, spot.z);
    const P = local(group, spot.x, y, spot.z, yaw);
    for (const x of [-2.7, 2.7]) { P.cyl(0.14, 3.4, steel, x, 1.7, -0.2); P.strut(steel, [x, 0.1, -1.6], [x, 2.6, -0.3], 0.1); }
    P.box(8.3, 4.3, 0.24, frame, 0, 4.9, -0.14, true);
    P.face(8, 4, adMaterial(n, true), 0, 4.9, 0.0);
    P.face(8, 4, adMaterial(n + 3, true), 0, 4.9, -0.28, Math.PI);                    // printed on the back as well
    P.box(8.3, 0.1, 0.5, steel, 0, 2.75, 0.2);                                       // catwalk
    for (const x of [-2.6, 0, 2.6]) { P.strut(steel, [x, 7.05, -0.1], [x, 7.35, 0.65], 0.06); P.box(0.4, 0.12, 0.22, lamp, x, 7.32, 0.68, false); }
    // solid: each leg and its back brace stop a car (the board itself hangs clear overhead)
    const c = Math.cos(yaw), sn = Math.sin(yaw), at = (lx, lz) => [spot.x + lx * c + lz * sn, spot.z - lx * sn + lz * c];
    for (const x of [-2.7, 2.7]) world.addWall([at(x, 0.05), at(x, -1.65)], { height: 3.4, thickness: 0.45, style: 'building' });
    placed.push([spot.x, spot.z]); keepOut.push({ x: spot.x, z: spot.z, r: 7 }); n++;
    // keep the view of it open
    for (const u of [8, 16]) keepOut.push({ x: spot.x + Math.sin(yaw) * u, z: spot.z + Math.cos(yaw) * u, r: 5 });
  }
}
