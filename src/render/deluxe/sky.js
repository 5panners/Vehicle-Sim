// Deluxe sky: bright gradient, sun glow and drifting puffy cumulus clouds, plus the reflection map built from it.
// Keeps the same `top` / `bottom` uniforms as the plain sky, so the time of day drives it unchanged.
import * as THREE from 'three';
import { natureTexture } from '../Nature.js';
import { lighting } from '../lighting.js';

export function deluxeSkyMaterial(top, bottom) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) }, uNoise: { value: natureTexture() }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.4) }, uDark: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 top; uniform vec3 bottom; uniform sampler2D uNoise; uniform float uTime; uniform vec3 uSun; uniform float uDark; varying vec3 vP;
      float dens(vec2 p){
        float a = texture2D(uNoise, p*0.11).b, b = texture2D(uNoise, p*0.37 + 0.31).g, c = texture2D(uNoise, p*1.3).r;
        return a*0.72 + b*0.26 + c*0.09;
      }
      void main(){
        vec3 d = normalize(vP);
        float h = max(d.y, 0.0);
        vec3 col = mix(bottom, top, pow(clamp(h*1.9,0.0,1.0), 0.62));
        float day = 1.0 - uDark;
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0,0.82,0.55) * (pow(s, 12.0)*0.18 + pow(s, 120.0)*0.7) * day;
        // clouds on a flat layer overhead; sampled twice, the second nearer the sun, to shade their undersides
        vec2 p = d.xz / (d.y + 0.22) * 0.85 + vec2(uTime*0.006, uTime*0.0025);
        float n = dens(p);
        float cover = smoothstep(0.565, 0.625, n) * smoothstep(0.015, 0.12, d.y);
        float lit = clamp((n - dens(p + uSun.xz*0.14))*7.0 + 0.5, 0.0, 1.0);
        vec3 cloud = mix(mix(top, bottom, 0.55)*0.98 + 0.06, vec3(1.18,1.13,1.06), lit);
        cloud = mix(cloud * 1.0, bottom*1.25 + 0.015, uDark);
        col = mix(col, cloud, cover*0.96);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/** reflection maps (day and night) for paint, glass and metal */
function envFor(renderer, top, horizon, ground, sunI) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { t: { value: new THREE.Color(top) }, h: { value: new THREE.Color(horizon) }, g: { value: new THREE.Color(ground) }, s: { value: sunI } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 t,h,g; uniform float s; varying vec3 vP; void main(){ vec3 d = normalize(vP); vec3 c = d.y>0.0 ? mix(h,t,pow(d.y,0.5)) : mix(h,g,pow(-d.y,0.35)); c += vec3(1.0,0.9,0.7)*s*pow(max(dot(d,normalize(vec3(0.4,0.75,0.45))),0.0),60.0); gl_FragColor = vec4(c,1.0); }',
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mat));
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(scene, 0.02).texture;
  pm.dispose();
  return tex;
}

export function deluxeEnvironment(renderer, scene) {
  const day = envFor(renderer, 0x1f6fd0, 0x7fb6dd, 0x2e5a20, 3), night = envFor(renderer, 0x02040a, 0x0a1020, 0x040603, 0);
  scene.environment = day;
  let tick = 0;
  return () => {
    const want = lighting.dark > 0.55 ? night : day; if (scene.environment !== want) scene.environment = want;
    // reflections are a touch of sheen, not a second light: full strength washes the paint colours out (cars can join at any time)
    if (tick++ % 30 === 0) scene.traverse((o) => { const m = o.material; for (const x of Array.isArray(m) ? m : m ? [m] : []) if (x.isMeshStandardMaterial && x.envMapIntensity === 1) x.envMapIntensity = 0.45; });
  };
}
