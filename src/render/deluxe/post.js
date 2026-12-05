// Deluxe post-processing: HDR render -> bloom -> tone mapping -> FXAA -> colour grade (punchier colour, soft vignette).
// (Multisampling the HDR buffer cost more than the whole rest of the chain, hence the edge filter instead.)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const Grade = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 0.9 }, uCon: { value: 1.05 }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uCon; uniform vec2 uTexel; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // gentle sharpening
      vec3 n = texture2D(tDiffuse, vUv+vec2(uTexel.x,0.0)).rgb + texture2D(tDiffuse, vUv-vec2(uTexel.x,0.0)).rgb + texture2D(tDiffuse, vUv+vec2(0.0,uTexel.y)).rgb + texture2D(tDiffuse, vUv-vec2(0.0,uTexel.y)).rgb;
      c = clamp(c + (c - n*0.25)*0.28, 0.0, 1.0);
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

export function makePost(renderer, scene, camera) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 1.05);
  const bloomSize = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bloomSize(w / 2, h / 2);   // a soft glow needs no detail
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FXAAShader); composer.addPass(fxaa);
  const grade = new ShaderPass(Grade); composer.addPass(grade);
  const size = new THREE.Vector2();
  let w = 0, h = 0, pr = 0;
  return {
    render() {
      renderer.getSize(size);
      const r = Math.min(renderer.getPixelRatio(), 1.5);                 // above 1.5x the extra pixels cost more than they show
      if (size.x !== w || size.y !== h || r !== pr) {
        w = size.x; h = size.y; pr = r;
        composer.setPixelRatio(r); composer.setSize(w, h);
        grade.uniforms.uTexel.value.set(1 / (w * r), 1 / (h * r));
        fxaa.material.uniforms.resolution.value.set(1 / (w * r), 1 / (h * r));
      }
      composer.render();
    },
  };
}
