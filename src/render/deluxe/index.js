// "Deluxe" graphics for a map that sets `deluxe: true`: a stylised, richly detailed look layered over the normal scenery.
// Nothing here touches physics or any other map.
import * as THREE from 'three';
import { deluxeSkyMaterial } from './sky.js';
import { time, turfMaterial, buildOuterLand, buildGrass } from './ground.js';
import { buildFlora } from './flora.js';
import { buildProps } from './props.js';
import { buildBuildings, buildBillboards } from './buildings.js';
import { lighting } from '../lighting.js';

/** fine-grained blue-grey tarmac with a bumpy, slightly glossy surface and rubbered-in line */
export function deluxeAsphalt() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), h = new Float32Array(S * S);
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < S * S; i++) { const r = rnd(); h[i] = r; const v = 66 + r * 24 + (r > 0.975 ? 22 : 0); img.data.set([v - 4, v, v + 11, 255], i * 4); }
  g.putImageData(img, 0, 0);
  const rubber = (x, w, a) => { const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, 'rgba(14,15,22,0)'); gr.addColorStop(0.5, `rgba(14,15,22,${a})`); gr.addColorStop(1, 'rgba(14,15,22,0)'); g.fillStyle = gr; g.fillRect(x, 0, w, S); };
  rubber(110, 110, 0.42); rubber(292, 110, 0.42); rubber(180, 150, 0.14);
  g.fillStyle = '#f4f6f8'; g.fillRect(8, 0, 11, S); g.fillRect(S - 19, 0, 11, S);
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
  const n = document.createElement('canvas'); n.width = n.height = S;
  const ng = n.getContext('2d'), ni = ng.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, dx = h[y * S + ((x + 1) % S)] - h[i], dy = h[((y + 1) % S) * S + x] - h[i];
    ni.data.set([128 - dx * 70, 128 - dy * 70, 255, 255], i * 4);
  }
  ng.putImageData(ni, 0, 0);
  const normalMap = new THREE.CanvasTexture(n); normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping; normalMap.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.22, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}

export const deluxeSky = deluxeSkyMaterial;

/** one red block and one white block, with a raised-edge shade between them */
export function deluxeKerbTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e0231d'; g.fillRect(0, 0, 16, 128); g.fillStyle = '#eceef0'; g.fillRect(0, 128, 16, 128);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, 16, 5); g.fillRect(0, 128, 16, 5);
  g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(0, 5, 16, 4); g.fillRect(0, 133, 16, 4);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

export function buildDeluxe(view) {
  const { world, scene } = view, group = new THREE.Group(); scene.add(group);
  buildBuildings(view, group);
  buildBillboards(view, group);                        // before the planting, so nothing grows in front of them
  const keepOut = view.keepOut || [];
  const turf = turfMaterial();
  for (const m of view.terrainChunks) m.material = turf;
  buildOuterLand(world, group);
  buildGrass(world, group, keepOut);
  buildFlora(world, group, keepOut);
  buildProps(view, group);
  const hemi = scene.children.find((o) => o.isHemisphereLight);
  if (hemi) { hemi.color.set(0xbfe0ff); hemi.groundColor.set(0x7a9a3c); }
  const sun = view.sky.material.uniforms, dir = new THREE.Vector3();
  view.updaters.push(() => {
    time.value = (performance.now() / 1000) % 3600;
    sun.uTime.value = time.value; sun.uDark.value = lighting.dark;
    if (view.sunDir) sun.uSun.value.copy(dir.copy(view.sunDir).normalize());
  });
}
