// Deluxe ground: saturated painterly turf on the terrain, rolling hills and mountains out to the horizon,
// and real grass blades that follow the camera.
import * as THREE from 'three';
import { natureTexture } from '../Nature.js';
import { fbm } from '../../world/noise.js';
import { SURF } from '../../world/Surfaces.js';
import { smoothstep } from '../../physics/math.js';

export const time = { value: 0 };

// one colour recipe for the turf, shared by the ground, the hills and the roots of the blades
export const TURF_GLSL = `
  vec3 turf(vec2 p, sampler2D nz){
    float big = texture2D(nz, p*0.0031).g, mid = texture2D(nz, p*0.017 + 0.21).b, fine = texture2D(nz, p*0.19).r;
    vec3 c = mix(vec3(0.065,0.19,0.04), vec3(0.16,0.34,0.06), smoothstep(0.34,0.66,big));
    c = mix(c, vec3(0.29,0.37,0.08), smoothstep(0.54,0.72,mid)*0.75);      // sunny yellow-green patches
    c = mix(c, vec3(0.045,0.14,0.06), smoothstep(0.46,0.30,mid)*0.6);       // deep cool patches
    float stripe = mod(floor((p.x + p.y*0.35)/5.0), 2.0);
    return c * (0.91 + 0.16*stripe) * (0.86 + 0.28*fine);
  }`;

export function turfMaterial({ hazeLimit = 1 } = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNz = { value: natureTexture() };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix*vec4(transformed,1.0)).xyz; vN = normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vN; uniform sampler2D uNz;${TURF_GLSL}`)
      .replace('#include <color_fragment>', `
        {
          vec3 v = vColor.rgb;
          float grassy = smoothstep(0.03, 0.12, v.g - max(v.r, v.b));          // only the green vertices turn into turf
          float grain = texture2D(uNz, vW.xz*0.31).r;
          vec3 other = v * (0.82 + 0.36*grain) * vec3(0.55, 0.56, 0.66);
          vec3 g = turf(vW.xz, uNz);
          g = mix(g, vec3(0.09,0.12,0.15)*(0.8+0.5*texture2D(uNz, vW.xz*0.05).a), smoothstep(0.34, 0.55, 1.0 - normalize(vN).y));   // rock on the steep flanks
          diffuseColor.rgb = mix(other, g, grassy);
        }`);
    if (hazeLimit < 1) sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, min(smoothstep(fogNear, fogFar, vFogDepth), ${hazeLimit.toFixed(2)}));
        #endif`);
  };
  mat.customProgramCacheKey = () => `deluxe-turf-${hazeLimit}`;
  return mat;
}

/** hills beyond the playable square, rising into a ring of peaks with snowy tops */
export function outerHeight(world, x, z) {
  const half = world.half, cx = Math.max(-half, Math.min(half, x)), cz = Math.max(-half, Math.min(half, z));
  const base = world.heightAtGrid(cx, cz);
  const out = Math.max(Math.abs(x), Math.abs(z)) - half;
  if (out <= 0) return base;
  const r = Math.hypot(x, z);
  const hills = smoothstep(10, 260, out) * (14 + 52 * Math.max(0, fbm(x * 0.0052 + 3, z * 0.0052, 4) + 0.35));
  const ridge = 1 - Math.abs(fbm(x * 0.0033 + 11, z * 0.0033 + 5, 4));
  const crag = 1 - Math.abs(fbm(x * 0.011 - 2, z * 0.011 + 9, 3));
  const peaks = smoothstep(560, 1000, r) * (25 + 210 * Math.pow(Math.max(0, ridge), 5) + 55 * Math.pow(Math.max(0, crag), 6));
  return base * (1 - smoothstep(0, 80, out)) + hills + peaks;
}

export function buildOuterLand(world, group) {
  const R = 1560, step = 20, n = (R * 2) / step + 1, half = world.half;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx = [];
  const grass = [0.12, 0.33, 0.06], rock = [0.10, 0.12, 0.23], snow = [0.82, 0.88, 1.0], forest = [0.03, 0.2, 0.06];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -R + i * step, z = -R + j * step, k = j * n + i;
    const inside = Math.max(Math.abs(x), Math.abs(z)) < half - 1;
    const y = outerHeight(world, x, z) - (inside || Math.max(Math.abs(x), Math.abs(z)) < half + 1 ? 0.7 : 0);
    pos.set([x, y, z], k * 3);
    let c = grass;
    const wob = fbm(x * 0.02, z * 0.02, 3) * 28;
    if (y + wob > 215) c = snow; else if (y + wob > 100) c = rock; else if (fbm(x * 0.008 + 7, z * 0.008, 3) > 0.18 && y > 12) c = forest;
    col.set(c, k * 3);
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const x0 = -R + i * step, z0 = -R + j * step;
    if (x0 >= -half + step && x0 + step <= half - step && z0 >= -half + step && z0 + step <= half - step) continue;   // the detailed terrain covers the middle
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, turfMaterial({ hazeLimit: 0.42 }));
  m.userData.noBatch = true; group.add(m);
}

/** is this spot open lawn (not tarmac, kerb, run-off, pit area or under a building)? */
export function isLawn(world, x, z, keepOut, margin = 2.4) {
  if (Math.abs(x) > world.half - 1 || Math.abs(z) > world.half - 1) return false;
  if (world.surfaceAt(x, z) !== SURF.Grass) return false;
  const info = world.trackInfo(x, z);
  if (info.index >= 0) {
    const T = world.track[info.index];
    if (info.dist < T.w / 2 + margin) return false;
    const pb = info.lat > 0 && world.map.pitBand?.(world, T);
    if (pb && info.dist < pb[1] + 7) return false;
  }
  return !keepOut.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r - 2) ** 2);
}

/** grass blades: one tile of clumps that wraps around the camera, planted from a height + lawn-mask texture */
export function buildGrass(world, group, keepOut, { tile = 64, count = 15000 } = {}) {
  const S = world.size + 1, data = new Float32Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i - world.half, z = j - world.half, k = (j * S + i) * 4;
    data[k] = world.heightAtGrid(x, z);
    data[k + 1] = isLawn(world, x, z, keepOut) ? 1 : 0;
  }
  const half = new Uint16Array(S * S * 4);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const map = new THREE.DataTexture(half, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;

  // a clump of five curved, tapering blades
  const pos = [], nor = [], tip = [], index = [];
  let v = 0, seed = 99; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * 6.283 + rnd(), r = 0.05 + rnd() * 0.2, h = 0.17 + rnd() * 0.17, w = 0.03 + rnd() * 0.018, lean = 0.04 + rnd() * 0.12;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r, dx = Math.cos(a), dz = Math.sin(a), sx = -dz * w, sz = dx * w;
    pos.push(ox - sx, 0, oz - sz, ox + sx, 0, oz + sz, ox - sx * 0.65 + dx * lean * 0.4, h * 0.6, oz - sz * 0.65 + dz * lean * 0.4, ox + sx * 0.65 + dx * lean * 0.4, h * 0.6, oz + sz * 0.65 + dz * lean * 0.4, ox + dx * lean, h, oz + dz * lean);
    tip.push(0, 0, 0.6, 0.6, 1);
    for (let k = 0; k < 5; k++) nor.push(0, 1, 0);
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v + 2, v + 3, v + 4); v += 5;
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  geo.setIndex(index);
  const off = new Float32Array(count * 4), side = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) off.set([((i % side) + rnd()) / side * tile, (Math.floor(i / side) + rnd()) / side * tile, rnd() * 6.283, 0.7 + rnd() * 0.65], i * 4);
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
  geo.instanceCount = count;

  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNz: { value: natureTexture() }, uMap: { value: map }, uTime: time, uTile: { value: tile }, uHalf: { value: world.half }, uSize: { value: S } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aOff; attribute float aTip; uniform sampler2D uMap, uNz; uniform float uTime, uTile, uHalf, uSize;
        varying vec3 vBlade; ${TURF_GLSL}`)
      .replace('#include <begin_vertex>', `
        vec2 cell = mod(aOff.xy - cameraPosition.xz + uTile*0.5, uTile) + cameraPosition.xz - uTile*0.5;
        vec4 m = texture2D(uMap, (cell + uHalf + 0.5) / uSize);
        float d = distance(cell, cameraPosition.xz);
        float s = aOff.w * smoothstep(0.7, 0.98, m.g) * (1.0 - smoothstep(uTile*0.3, uTile*0.49, d));
        float ca = cos(aOff.z), sa = sin(aOff.z);
        vec3 p = vec3(position.x*ca - position.z*sa, position.y, position.x*sa + position.z*ca) * s;
        float gust = sin(uTime*1.7 + cell.x*0.21 + cell.y*0.17) + 0.5*sin(uTime*3.1 + cell.x*0.57 - cell.y*0.43);
        p.xz += vec2(0.055, 0.035) * gust * aTip * aTip * s;
        vec3 transformed = p + vec3(cell.x, m.r - 0.02, cell.y);
        vec3 root = turf(cell, uNz);
        vBlade = mix(root*0.82, root*1.35 + vec3(0.04,0.05,0.005), aTip);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');   // both faces lit like the lawn
  };
  mat.customProgramCacheKey = () => 'deluxe-grass';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.noBatch = true;
  group.add(mesh);
}
