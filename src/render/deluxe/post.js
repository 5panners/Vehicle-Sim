// Deluxe post-processing: HDR render -> bloom (after dark only) -> tone mapping -> one pass that smooths edges and grades.
// (Multisampling the HDR buffer cost more than the whole rest of the chain, hence the edge filter instead.)
// The render resolution backs off on its own when the frame rate cannot be held.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { lighting } from '../lighting.js';

const Grade = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 0.9 }, uCon: { value: 1.05 }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uCon; uniform vec2 uTexel; varying vec2 vUv;
    const vec3 LUMA = vec3(0.299, 0.587, 0.114);
    // compact FXAA: blur along the edge direction found from the four diagonal neighbours; flat areas return at once
    vec3 smoothed(){
      vec3 m = texture2D(tDiffuse, vUv).rgb;
      float nw = dot(texture2D(tDiffuse, vUv + vec2(-1.0,-1.0)*uTexel).rgb, LUMA), ne = dot(texture2D(tDiffuse, vUv + vec2(1.0,-1.0)*uTexel).rgb, LUMA);
      float sw = dot(texture2D(tDiffuse, vUv + vec2(-1.0,1.0)*uTexel).rgb, LUMA), se = dot(texture2D(tDiffuse, vUv + vec2(1.0,1.0)*uTexel).rgb, LUMA);
      float lm = dot(m, LUMA), lo = min(lm, min(min(nw,ne), min(sw,se))), hi = max(lm, max(max(nw,ne), max(sw,se)));
      if (hi - lo < max(0.04, hi*0.12)) return m;
      vec2 dir = vec2(-((nw+ne) - (sw+se)), (nw+sw) - (ne+se));
      float shrink = max((nw+ne+sw+se)*0.03125, 0.0078);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + shrink), -8.0, 8.0) * uTexel;
      vec3 a = 0.5*(texture2D(tDiffuse, vUv - dir/6.0).rgb + texture2D(tDiffuse, vUv + dir/6.0).rgb);
      vec3 b = a*0.5 + 0.25*(texture2D(tDiffuse, vUv - dir*0.5).rgb + texture2D(tDiffuse, vUv + dir*0.5).rgb);
      float lb = dot(b, LUMA);
      return (lb < lo || lb > hi) ? a : b;
    }
    void main(){
      vec3 c = smoothed();
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = mix(vec3(l), c, uSat);
      c = clamp((c - 0.5)*uCon + 0.49, 0.0, 1.0);
      c += vec3(-0.008, 0.004, 0.028) * (1.0 - smoothstep(0.0, 0.55, l));      // cool shadows
      c *= mix(vec3(1.0), vec3(1.035, 1.012, 0.97), smoothstep(0.45, 0.95, l)); // warm highlights
      vec2 q = vUv - 0.5;
      c *= 1.0 - 0.17*smoothstep(0.2, 0.75, dot(q,q)*1.7);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/**
 * Picks the render scale from how fast frames are arriving: down a step when the last two seconds could not hold ~55 fps,
 * back up after ten good seconds. A step up that immediately has to be undone is not tried again.
 */
function governor(steps = [1.5, 1.25, 1.1, 1.0]) {
  let level = 0, floor = 0, last = 0, sum = 0, n = 0, good = 0, raisedAt = -1e9;
  return () => {
    const now = performance.now(), dt = now - last; last = now;
    if (dt > 0 && dt < 100) { sum += dt; n++; }                    // longer gaps are pauses (tab hidden, loading), not slow frames
    if (sum >= 2000) {
      const avg = sum / n; sum = 0; n = 0;
      if (avg > 18.5) { good = 0; if (level < steps.length - 1) { if (now - raisedAt < 6000) floor = level + 1; level++; } }
      else if (avg < 17.4 && ++good >= 5 && level > floor) { good = 0; level--; raisedAt = now; }
    }
    return steps[level];
  };
}

export function makePost(renderer, scene, camera) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 1.05);
  const bloomSize = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bloomSize(w / 2, h / 2);   // a soft glow needs no detail
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade); composer.addPass(grade);
  const size = new THREE.Vector2(), scale = governor();
  let w = 0, h = 0, pr = 0;
  return {
    render() {
      renderer.getSize(size);
      const r = Math.min(renderer.getPixelRatio(), scale());
      if (size.x !== w || size.y !== h || r !== pr) {
        w = size.x; h = size.y; pr = r;
        composer.setPixelRatio(r); composer.setSize(w, h);
        grade.uniforms.uTexel.value.set(1 / (w * r), 1 / (h * r));
      }
      bloom.enabled = lighting.dark > 0.1;                           // by day almost nothing is bright enough to glow
      composer.render();
    },
  };
}
