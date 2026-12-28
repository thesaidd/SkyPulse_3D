import * as THREE from 'three';
import type { Aircraft } from '../types';
import { isGrounded } from '../sim/flight';
import { FOG_GLSL, ROLE_COLOR, type SharedUniforms } from './themes';

const POINTS = 110;
const INTERVAL = 0.32;

interface Sample {
  x: number;
  y: number;
  z: number;
  a: number;
}

/** Kameraya dönük şerit halinde sönümlenen uçuş izi. */
export class Trail {
  mesh: THREE.Mesh;
  private samples: Sample[] = [];
  private last = -1;
  private pos: Float32Array;
  private tan: Float32Array;
  private alpha: Float32Array;
  private geo = new THREE.BufferGeometry();
  private tint: { value: THREE.Color };
  private boost = { value: 1 };
  private base: THREE.Color;

  constructor(ac: Aircraft, u: SharedUniforms) {
    const n = (POINTS + 1) * 2;
    this.pos = new Float32Array(n * 3);
    this.tan = new Float32Array(n * 3);
    this.alpha = new Float32Array(n);
    const side = new Float32Array(n);
    const index: number[] = [];
    for (let i = 0; i <= POINTS; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      if (i < POINTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const dyn = (arr: Float32Array, size: number) => {
      const b = new THREE.BufferAttribute(arr, size);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    this.geo.setAttribute('position', dyn(this.pos, 3));
    this.geo.setAttribute('aTan', dyn(this.tan, 3));
    this.geo.setAttribute('aAlpha', dyn(this.alpha, 1));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setIndex(index);

    this.base = new THREE.Color(ROLE_COLOR[ac.role]);
    this.tint = { value: this.base.clone() };
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...u, uTint: this.tint, uBoost: this.boost },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aTan; attribute float aAlpha, aSide;
        uniform float uPixel, uBoost;
        varying float vA, vS, vD;
        void main() {
          vec4 mv = viewMatrix * vec4(position, 1.0);
          vec3 t = (viewMatrix * vec4(aTan, 0.0)).xyz;
          vec3 s = cross(t, -mv.xyz);
          float l = length(s);
          float d = length(mv.xyz);
          s = l > 1e-4 ? s / l : vec3(0.0, 1.0, 0.0);
          float w = max(0.55, d / uPixel * 1.5) * mix(0.35, 1.0, aAlpha) * mix(1.0, 1.35, uBoost - 1.0);
          mv.xyz += s * aSide * w;
          vA = aAlpha * smoothstep(14.0, 60.0, d);
          vS = aSide; vD = d;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA, vS, vD; uniform vec3 uTint; uniform float uBoost, uThermal;
        ${FOG_GLSL}
        void main() {
          float core = exp(-vS * vS * 2.6);
          vec3 c = mix(uTint, vec3(0.55), uThermal);
          gl_FragColor = vec4(c * core * vA * vA * 0.95 * uBoost * (1.0 - fogFactor(vD) * 0.8), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  setStyle(selected: boolean, override: string | null): void {
    this.boost.value = selected ? 1.7 : 1;
    if (override) this.tint.value.set(override);
    else this.tint.value.copy(this.base);
  }

  update(ac: Aircraft, time: number): void {
    const head: Sample = { x: ac.pos.x, y: ac.pos.y, z: ac.pos.z, a: isGrounded(ac) ? 0 : 1 };
    if (this.last < 0 || time - this.last >= INTERVAL) {
      this.samples.unshift(head);
      if (this.samples.length > POINTS) this.samples.length = POINTS;
      this.last = time;
    }
    const s = this.samples;
    const n = s.length;
    const offset = Math.min(1, (time - this.last) / INTERVAL);
    for (let i = 0; i <= POINTS; i++) {
      const p = i === 0 ? head : s[Math.min(i - 1, n - 1)];
      const prev = i <= 1 ? head : s[Math.min(i - 2, n - 1)];
      const next = s[Math.min(i, n - 1)];
      const age = i === 0 ? 0 : (i - 1 + offset) / POINTS;
      const a = p.a * Math.max(0, 1 - age);
      for (let k = 0; k < 2; k++) {
        const v = (i * 2 + k) * 3;
        this.pos[v] = p.x;
        this.pos[v + 1] = p.y;
        this.pos[v + 2] = p.z;
        this.tan[v] = prev.x - next.x;
        this.tan[v + 1] = prev.y - next.y;
        this.tan[v + 2] = prev.z - next.z;
        this.alpha[i * 2 + k] = i > n ? 0 : a;
      }
    }
    for (const key of ['position', 'aTan', 'aAlpha']) this.geo.attributes[key].needsUpdate = true;
  }
}
