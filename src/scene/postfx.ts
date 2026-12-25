import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Theme } from './themes';

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uThermal: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1.6 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uThermal, uTime, uAspect;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 iron(float t) {
      vec3 c = mix(vec3(0.01, 0.01, 0.05), vec3(0.16, 0.02, 0.36), smoothstep(0.0, 0.2, t));
      c = mix(c, vec3(0.66, 0.08, 0.42), smoothstep(0.2, 0.42, t));
      c = mix(c, vec3(0.95, 0.38, 0.08), smoothstep(0.42, 0.62, t));
      c = mix(c, vec3(1.0, 0.8, 0.16), smoothstep(0.62, 0.82, t));
      return mix(c, vec3(1.0, 1.0, 0.92), smoothstep(0.82, 1.0, t));
    }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float n = h(vUv * 913.0 + fract(uTime) * 7.0) - 0.5;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, iron(clamp(l * 1.25 + n * 0.035, 0.0, 1.0)), uThermal);
      vec2 p = (vUv - 0.5) * vec2(min(uAspect, 1.9) / 1.6, 1.0);
      c *= 1.0 - dot(p, p) * 0.55;
      c += n * 0.012;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/** Sahne → bloom → ACES tonlama → termal palet / vinyet. */
export class PostFx {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finish: ShaderPass;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.55, 0.42);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.finish);
  }

  applyTheme(t: Theme): void {
    this.bloom.strength = t.bloom;
    this.renderer.toneMappingExposure = t.exposure;
    this.finish.uniforms.uThermal.value = t.thermal ? 1 : 0;
  }

  setBloom(on: boolean): void {
    this.bloom.enabled = on;
  }

  resize(w: number, h: number, ratio: number): void {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.finish.uniforms.uAspect.value = w / h;
  }

  render(time: number, dt: number): void {
    this.finish.uniforms.uTime.value = time;
    this.composer.render(dt);
  }

  dispose(): void {
    this.bloom.dispose();
    this.composer.dispose();
  }
}
