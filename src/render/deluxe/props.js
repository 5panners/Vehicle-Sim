// Deluxe trackside life: tyre stacks, bunting and waving flags, a crowd in the stands, hot-air balloons and an airship.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../../world/noise.js';
import { bannerTexture } from '../scenery/lowpoly.js';
import { time } from './ground.js';

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
const CANDY = [0xff3b3b, 0xffc21a, 0x1fb6ff, 0x7ddc2f, 0xff6fd0, 0xffffff];

function instanced(group, geo, mat, list, cast = true) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, k) => { q.setFromAxisAngle(up, t.a || 0); pos.set(t.x, t.y, t.z); sc.setScalar(t.s || 1); m4.compose(pos, q, sc); im.setMatrixAt(k, m4); if (t.c !== undefined) im.setColorAt(k, col.set(t.c)); });
  im.castShadow = cast; im.receiveShadow = true; group.add(im); return im;
}

/** painted tyre stacks along every tyre wall (the physics wall stays exactly where it was) */
function tyres(world, group) {
  const tyre = new THREE.TorusGeometry(0.25, 0.115, 4, 8); tyre.rotateX(Math.PI / 2);
  const list = [];
  let run = 0, n = 0;
  for (const w of world.walls) {
    if (w.style !== 'tyrewall') continue;
    for (; run < w.len; run += 0.66) {
      const u = run / w.len, x = w.ax + w.dx * u, z = w.az + w.dz * u;
      const block = Math.floor(n / 7) % 4, c = block === 0 ? 0xe83a30 : block === 2 ? 0xf4f4f0 : 0x2a2d33;
      for (let k = 0; k < 4; k++) list.push({ x, y: w.base + 0.11 + k * 0.22, z, c: k === 3 && c === 0x2a2d33 ? 0x34383f : c });
      n++;
    }
    run -= w.len;
  }
  instanced(group, tyre, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }), list, false);
}

/** cloth that ripples in the wind (flags: pinned at the left edge; bunting: hanging from the top) */
function clothMaterial(opts, mode) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aW; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 wp = (instanceMatrix * vec4(position,1.0)).xyz;
        #else
          vec3 wp = position;
        #endif
        float ph = wp.x*0.9 + wp.z*0.7;
        transformed.${mode === 'flag' ? 'z' : 'x'} += aW * ${mode === 'flag' ? '0.22' : '0.07'} * sin(uTime*${mode === 'flag' ? '6.0' : '4.0'} - ${mode === 'flag' ? 'position.x*3.4 + ph*0.2' : 'ph*3.0'});`);
  };
  m.customProgramCacheKey = () => `deluxe-cloth-${mode}`;
  return m;
}

function flags(view, group, frame, hw) {
  const { world } = view, L = world.map.length;
  const cloth = new THREE.PlaneGeometry(2.1, 1.1, 14, 4); cloth.translate(1.05, 0, 0);
  cloth.setAttribute('aW', new THREE.Float32BufferAttribute(Array.from({ length: cloth.attributes.position.count }, (_, i) => cloth.attributes.position.getX(i) / 2.1), 1));
  const pole = new THREE.CylinderGeometry(0.05, 0.08, 7, 6); pole.translate(0, 3.5, 0);
  const poles = [], cloths = [];
  let k = 0;
  const add = (d, lat) => {
    const f = frame(d, lat);
    if (world.trackInfo(f.x, f.z).dist < hw(d) + 4) return;
    poles.push({ x: f.x, y: f.y, z: f.z }); cloths.push({ x: f.x, y: f.y + 6.4, z: f.z, a: 0.6, c: CANDY[k++ % 5] });
  };
  for (let d = -45; d < 120; d += 9) add(d, -(hw(d) + 15.5));
  for (const d of Object.values(world.map.corners)) for (let o = -8; o <= 8; o += 8) { const side = world.map.outside(world, d); add(d + o, side * (hw(d + o) + 8.5)); }
  instanced(group, pole, new THREE.MeshStandardMaterial({ color: 0xe8edf2, metalness: 0.6, roughness: 0.3 }), poles);
  instanced(group, cloth, clothMaterial({}, 'flag'), cloths, false);
}

/** strings of pennants swooping over the pit straight and the infield */
function bunting(view, group, frame, hw) {
  const P = [], C = [], W = [], c = new THREE.Color();
  const wire = [];
  const string = (a, b, sag) => {
    const len = a.distanceTo(b), n = Math.floor(len / 0.55), dir = b.clone().sub(a).normalize();
    const at = (u) => a.clone().lerp(b, u).setY(a.y + (b.y - a.y) * u - sag * 4 * u * (1 - u));
    for (let i = 0; i < n; i++) {
      const p = at(i / n), p2 = at((i + 0.8) / n), mid = p.clone().add(p2).multiplyScalar(0.5); mid.y -= 0.5; mid.addScaledVector(dir, 0.02);
      c.set(CANDY[i % 5]);
      for (const [v, w] of [[p, 0], [p2, 0], [mid, 1]]) { P.push(v.x, v.y, v.z); C.push(c.r, c.g, c.b); W.push(w); }
      wire.push(p, at((i + 1) / n));
    }
  };
  const post = new THREE.CylinderGeometry(0.07, 0.1, 7.4, 6); post.translate(0, 3.7, 0);
  const posts = [];
  const V = (f, h) => new THREE.Vector3(f.x, f.y + h, f.z);
  for (const d of [34, 66, 98]) {
    const a = frame(d, -(hw(d) + 4.6)), b = frame(d, hw(d) + 6.6);
    posts.push({ x: a.x, y: a.y, z: a.z }, { x: b.x, y: b.y, z: b.z });
    string(V(a, 7.3), V(b, 7.3), 0.9);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aW', new THREE.Float32BufferAttribute(W, 1));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, clothMaterial({ vertexColors: true, emissive: 0x222222 }, 'bunting')); m.userData.noBatch = true; group.add(m);
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), new THREE.LineBasicMaterial({ color: 0x2b2b2b })));
  instanced(group, post, new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.6, roughness: 0.35 }), posts);
}

/** spectators on the stand rows, bobbing as they cheer */
function crowd(view, group) {
  // blocky figures: a box for the body and a box for the head, 24 triangles a spectator (x faces the track, z runs along the row)
  const body = new THREE.BoxGeometry(0.24, 0.56, 0.36); body.translate(0, 0.3, 0);
  const head = new THREE.BoxGeometry(0.2, 0.22, 0.22); head.translate(0, 0.71, 0);
  const rand = rng(31), bodies = [], heads = [];
  const skins = [0xf2c9a0, 0xd89a6c, 0xa86b45, 0x7a4a30, 0xffd9b8];
  for (const r of view.standRows || []) {
    for (let u = -r.len / 2 + 0.4; u < r.len / 2 - 0.4; u += 0.62) {
      if (rand() < 0.22) continue;
      const x = r.x + r.tx * (u + (rand() - 0.5) * 0.2), z = r.z + r.tz * (u + (rand() - 0.5) * 0.2), s = 0.85 + rand() * 0.25;
      const a = Math.atan2(r.tx, r.tz) + (rand() - 0.5) * 0.35;           // squared up to the row, each turned a little
      bodies.push({ x, y: r.y, z, s, a, c: CANDY[(rand() * CANDY.length) | 0] }); heads.push({ x, y: r.y, z, s, a, c: skins[(rand() * skins.length) | 0] });
    }
  }
  const bob = () => {
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = fract(sin(instanceMatrix[3][0]*12.9 + instanceMatrix[3][2]*78.2)*4375.5);
          transformed.y += max(0.0, sin(uTime*(3.0 + 4.0*ph) + ph*40.0)) * 0.16 * step(0.45, ph);`);
    };
    m.customProgramCacheKey = () => 'deluxe-crowd';
    return m;
  };
  instanced(group, body, bob(), bodies, false); instanced(group, head, bob(), heads, false);
}

function balloon(a, b) {
  const g = new THREE.Group();
  const profile = [[0.9, -7.4], [2.2, -6.2], [4.6, -3.6], [6.1, -0.6], [6.4, 1.8], [5.6, 4.4], [3.6, 6.2], [1.5, 7.1], [0.01, 7.35]].map(([x, y]) => new THREE.Vector2(x, y));
  const env = new THREE.LatheGeometry(profile, 24).toNonIndexed();
  const p = env.attributes.position, colour = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const mx = p.getX(i) + p.getX(i + 1) + p.getX(i + 2), mz = p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2);
    const gore = Math.floor(((Math.atan2(mz, mx) + Math.PI) / (Math.PI * 2)) * 12) % 2;
    c.set(gore ? a : b);
    for (let k = 0; k < 3; k++) colour.set([c.r, c.g, c.b], (i + k) * 3);
  }
  env.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  const skin = new THREE.Mesh(env, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x181818 }));
  const basket = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 2), new THREE.MeshLambertMaterial({ color: 0x9a6a37 })); basket.position.y = -10.4;
  g.add(skin, basket);
  for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) { const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 4), basket.material); rope.position.set(x, -8.5, z); g.add(rope); }
  g.userData.noBatch = true;
  return g;
}

function airship() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshStandardMaterial({ color: 0xffb413, roughness: 0.4, metalness: 0.15 })); hull.scale.set(15, 4.6, 4.6);
  const finMat = new THREE.MeshLambertMaterial({ color: 0x1763d6 });
  for (const [y, z, rx] of [[3.2, 0, 0], [-3.2, 0, 0], [0, 3.2, Math.PI / 2], [0, -3.2, Math.PI / 2]]) { const fin = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.25), finMat); fin.position.set(-12.6, y, z); fin.rotation.x = rx; g.add(fin); }
  const cab = new THREE.Mesh(new THREE.BoxGeometry(5, 1.3, 1.8), finMat); cab.position.set(1, -5, 0);
  const tex = bannerTexture('APEX RING', { bg: '#1763d6', fg: '#ffffff', w: 512, h: 128 }); tex.colorSpace = THREE.SRGBColorSpace;
  for (const s of [-1, 1]) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map: tex })); sign.position.set(0, 0, s * 4.75); if (s < 0) sign.rotation.y = Math.PI; g.add(sign); }
  g.add(hull, cab); g.userData.noBatch = true;
  return g;
}

export function buildProps(view, group) {
  const { world } = view, map = world.map, T = world.track, M = T.length, L = map.length;
  const idx = (d) => Math.round((((d % L) + L) % L) * M / L) % M;
  const frame = (d, lat = 0) => { const t = T[idx(d)], x = t.x + t.rx * lat, z = t.z + t.rz * lat; return { x, z, y: world.heightAtGrid(x, z), t }; };
  const hw = (d) => T[idx(d)].w / 2;
  tyres(world, group);
  flags(view, group, frame, hw);
  bunting(view, group, frame, hw);
  crowd(view, group);

  const balloons = [[0xff3b30, 0xffd60a, -190, 62, -120], [0x0a84ff, 0xffffff, 160, 82, -230], [0xbf5af2, 0x64d2ff, 250, 55, 90], [0x30d158, 0xffffff, -120, 96, 260], [0xff9f0a, 0xff375f, 40, 74, -330]].map(([a, b, x, y, z], k) => {
    const g = balloon(a, b); g.position.set(x, y, z); group.add(g); return { g, y, k };
  });
  const ship = airship(); group.add(ship);
  view.updaters.push(() => {
    const s = time.value;
    for (const b of balloons) b.g.position.y = b.y + Math.sin(s * 0.21 + b.k * 2) * 3;
    const a = s * 0.016 + 2.2;
    ship.position.set(Math.cos(a) * 190, 66, Math.sin(a) * 190); ship.rotation.y = -a - Math.PI / 2;
  });
}
