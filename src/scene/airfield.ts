import * as THREE from 'three';
import { AIRFIELD as A, NFZ } from '../sim/config';
import { PAD_COUNT, STAND_COUNT, padPosition, standPosition } from '../sim/fleet';
import type { LightSpec } from './environment';
import { FOG_GLSL, type SharedUniforms } from './themes';

const SURFACE = { x0: -800, x1: -300, z0: 296, z1: 496 };

function paintSurface(): THREE.CanvasTexture {
  const w = SURFACE.x1 - SURFACE.x0;
  const h = SURFACE.z1 - SURFACE.z0;
  const S = 8;
  const cv = document.createElement('canvas');
  cv.width = w * S;
  cv.height = h * S;
  const g = cv.getContext('2d')!;
  g.scale(S, S);
  g.translate(-SURFACE.x0, -SURFACE.z0);

  g.fillStyle = '#101b24';
  g.fillRect(-690, 300, 330, 78);
  g.fillStyle = '#0d1820';
  g.fillRect(A.thresholdX - 4, A.taxiwayZ - 6, A.runwayEndX - A.thresholdX - 6, 12);
  g.fillRect(A.thresholdX + 6, A.taxiwayZ, 16, 34);
  g.fillRect(A.runwayEndX - 24, A.taxiwayZ, 16, 34);
  g.fillStyle = '#0a1219';
  g.fillRect(A.thresholdX - 12, A.runwayZ - A.runwayWidth / 2, A.runwayEndX - A.thresholdX + 24, A.runwayWidth);
  g.fillStyle = '#0f1a22';
  g.fillRect(A.padX - 20, A.padZ - 15, (PAD_COUNT - 1) * A.padSpacing + 40, 30);

  // Pist işaretleri.
  g.fillStyle = '#c9d6dc';
  for (let x = A.thresholdX + 62; x < A.runwayEndX - 40; x += 15) g.fillRect(x, A.runwayZ - 0.4, 8, 0.8);
  for (let i = 0; i < 6; i++) {
    for (const s of [-1, 1]) {
      g.fillRect(A.thresholdX + 4, A.runwayZ + s * (1.6 + i * 1.45) - 0.4, 12, 0.8);
      g.fillRect(A.runwayEndX - 16, A.runwayZ + s * (1.6 + i * 1.45) - 0.4, 12, 0.8);
    }
  }
  for (const s of [-1, 1]) {
    g.fillRect(A.thresholdX + 52, A.runwayZ + s * 4.4 - 1, 14, 2);
    g.fillRect(A.thresholdX, A.runwayZ + s * 10.2 - 0.2, A.runwayEndX - A.thresholdX, 0.4);
  }
  g.font = '700 13px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const num = (text: string, x: number, rot: number) => {
    g.save();
    g.translate(x, A.runwayZ);
    g.rotate(rot);
    g.fillText(text, 0, 0);
    g.restore();
  };
  num('09', A.thresholdX + 30, Math.PI / 2);
  num('27', A.runwayEndX - 30, -Math.PI / 2);

  // Taksi hattı ve park yerleri.
  g.strokeStyle = '#d9a23a';
  g.lineWidth = 0.5;
  g.beginPath();
  g.moveTo(A.runwayEndX - 14, A.runwayZ);
  g.lineTo(A.runwayEndX - 14, A.taxiwayZ);
  g.lineTo(A.thresholdX + 14, A.taxiwayZ);
  g.lineTo(A.thresholdX + 14, A.runwayZ);
  for (let i = 0; i < STAND_COUNT; i++) {
    const p = standPosition(i);
    g.moveTo(p.x, A.taxiwayZ);
    g.lineTo(p.x, p.z);
  }
  g.stroke();
  g.strokeStyle = 'rgba(201,214,220,0.55)';
  g.lineWidth = 0.35;
  for (let i = 0; i < STAND_COUNT; i++) {
    const p = standPosition(i);
    g.strokeRect(p.x - 13, p.z - 13, 26, 24);
  }
  for (let i = 0; i < PAD_COUNT; i++) {
    const p = padPosition(i);
    g.lineWidth = 0.7;
    g.strokeStyle = '#d9a23a';
    g.beginPath();
    g.arc(p.x, p.z, 10, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#c9d6dc';
    g.font = '700 9px sans-serif';
    g.fillText('H', p.x, p.z + 0.4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export interface Airfield {
  group: THREE.Group;
  lights: LightSpec[];
  /** Işık yansıtan gövdeler; tema geçişinde renklendirilir. */
  structures: THREE.MeshStandardMaterial[];
  update(time: number): void;
}

export function createAirfield(u: SharedUniforms): Airfield {
  const group = new THREE.Group();
  const y = A.y;
  const w = SURFACE.x1 - SURFACE.x0;
  const h = SURFACE.z1 - SURFACE.z0;

  // Boyasız alanlar saydam kalır; arazi ızgarası altından görünür.
  const surfaceMat = new THREE.ShaderMaterial({
    uniforms: { ...u, uMap: { value: paintSurface() } },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vD;
      void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vD; uniform sampler2D uMap; uniform float uThermal;
      ${FOG_GLSL}
      void main() {
        vec4 t = texture2D(uMap, vUv);
        vec3 c = mix(t.rgb * 0.75, vec3(dot(t.rgb, vec3(0.2)) + 0.03), uThermal);
        gl_FragColor = vec4(applyFog(c, vD), t.a);
      }`,
  });
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), surfaceMat);
  surface.position.set((SURFACE.x0 + SURFACE.x1) / 2, y + 0.12, (SURFACE.z0 + SURFACE.z1) / 2);
  surface.renderOrder = 1;
  group.add(surface);

  const wall = new THREE.MeshStandardMaterial({ color: '#25343f', roughness: 0.75, metalness: 0.2 });
  const roof = new THREE.MeshStandardMaterial({ color: '#33464f', roughness: 0.5, metalness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: '#16303a', emissive: '#6fd6e8', emissiveIntensity: 0.42, roughness: 0.2 });
  const doorway = new THREE.MeshStandardMaterial({ color: '#30281c', emissive: '#ffb765', emissiveIntensity: 0.55 });
  const box = (m: THREE.Material, sx: number, sy: number, sz: number, x: number, by: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    b.position.set(x, y + by + sy / 2, z);
    group.add(b);
    return b;
  };

  // Terminal.
  box(wall, 120, 9, 18, -430, 0, 306);
  box(glass, 118, 3.2, 18.4, -430, 3.4, 306);
  box(roof, 126, 1, 24, -430, 9, 308);
  // Hangarlar.
  for (let i = 0; i < 3; i++) {
    const x = -600 - i * 38;
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 28, 28, 1, false, -Math.PI / 2, Math.PI), roof);
    arch.rotation.x = Math.PI / 2;
    arch.rotation.y = 0;
    arch.scale.set(1, 1, 0.82);
    arch.position.set(x, y, 312);
    arch.rotation.set(-Math.PI / 2, 0, 0);
    group.add(arch);
    box(doorway, 20, 8, 0.6, x, 0, 326.2);
  }

  // Kontrol kulesi ve dönen radar anteni.
  const { x: tx, z: tz } = A.tower;
  const lathe = (pts: Array<[number, number]>, m: THREE.Material, seg = 24) => {
    const o = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, py]) => new THREE.Vector2(r, py)), seg), m);
    o.position.set(tx, y, tz);
    group.add(o);
  };
  lathe([[5.5, 0], [3.4, 6], [3, 38], [5.2, 43], [7.4, 45]], wall);
  lathe([[7.4, 45], [8.8, 50.5]], glass, 12);
  lathe([[9.6, 50.5], [9.8, 52], [4, 54], [0, 54.2]], roof, 12);
  const antenna = new THREE.Group();
  antenna.position.set(tx, y + 57, tz);
  const dish = new THREE.Mesh(new THREE.BoxGeometry(12, 2.6, 0.7), roof);
  dish.position.z = -1;
  antenna.add(dish, new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 5, 8), wall));
  group.add(antenna);

  // Meydan döner farı: iki yöne huzme.
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uThermal: u.uThermal },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying float vT; void main(){ vT = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying float vT; uniform float uThermal; void main(){ gl_FragColor = vec4(vec3(0.6,0.95,0.85) * vT * vT * 0.09 * (1.0 - uThermal), 1.0); }`,
  });
  const beamGeo = new THREE.ConeGeometry(16, 240, 20, 1, true).translate(0, -120, 0).rotateX(Math.PI / 2 - 0.05);
  const beams = new THREE.Group();
  beams.position.set(tx, y + 55, tz);
  const b2 = new THREE.Mesh(beamGeo, beamMat);
  b2.rotation.y = Math.PI;
  beams.add(new THREE.Mesh(beamGeo, beamMat), b2);
  group.add(beams);

  const lights: LightSpec[] = [];
  const ly = y + 0.7;
  const half = A.runwayWidth / 2 + 0.8;
  for (let x = A.thresholdX; x <= A.runwayEndX; x += 14) {
    const c = x > A.runwayEndX - 90 ? '#ffb13d' : '#eaf6ff';
    lights.push({ pos: [x, ly, A.runwayZ - half], color: c, size: 2.5 }, { pos: [x, ly, A.runwayZ + half], color: c, size: 2.5 });
  }
  for (let i = -5; i <= 5; i++) {
    lights.push({ pos: [A.thresholdX - 3, ly, A.runwayZ + i * 2.1], color: '#38ff8f', size: 2.6 });
    lights.push({ pos: [A.runwayEndX + 3, ly, A.runwayZ + i * 2.1], color: '#ff3b3b', size: 2.6 });
  }
  // Yaklaşma ışıkları: eşiğe doğru koşan sıralı flaş.
  for (let i = 0; i < 16; i++) {
    const x = A.thresholdX - 16 - i * 13;
    lights.push({ pos: [x, ly + 0.8, A.runwayZ], color: '#f4fbff', size: 6.5, mode: 2, rate: 1.1, phase: i / 16 });
    for (const s of [-3, 3]) lights.push({ pos: [x, ly + 0.4, A.runwayZ + s], color: '#ffe9c2', size: 1.8 });
  }
  // PAPI.
  for (let i = 0; i < 4; i++) lights.push({ pos: [A.touchdownX - 6, ly, A.runwayZ - 19 - i * 3], color: i < 2 ? '#ffffff' : '#ff4a4a', size: 3 });
  for (let x = A.thresholdX + 14; x <= A.runwayEndX - 14; x += 15) {
    lights.push({ pos: [x, ly, A.taxiwayZ - 6], color: '#3f7bff', size: 1.9 }, { pos: [x, ly, A.taxiwayZ + 6], color: '#3f7bff', size: 1.9 });
  }
  for (let i = 0; i < PAD_COUNT; i++) {
    const p = padPosition(i);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      lights.push({ pos: [p.x + Math.cos(a) * 11.5, ly, p.z + Math.sin(a) * 11.5], color: '#5affb0', size: 1.8, mode: 1, rate: 0.5, phase: k / 10 });
    }
  }
  for (let x = -690; x <= -380; x += 44) lights.push({ pos: [x, y + 13, 299], color: '#ffe0ae', size: 6 });
  lights.push({ pos: [tx, y + 61, tz], color: '#ff3b3b', size: 9, mode: 1, rate: 0.6 });

  return {
    group,
    lights,
    structures: [wall, roof],
    update(time) {
      antenna.rotation.y = -time * ((Math.PI * 2) / 4);
      beams.rotation.y = -time * 0.55;
    },
  };
}

export interface NoFlyZone {
  group: THREE.Group;
  lights: LightSpec[];
  structures: THREE.MeshStandardMaterial[];
  /** 0..1 — çevrede kaçınma manevrası yapan araç varken parlar. */
  heat: { value: number };
}

/** Uçuşa yasak bölge kubbesi ve koruduğu enerji santrali. */
export function createNoFlyZone(u: SharedUniforms): NoFlyZone {
  const group = new THREE.Group();
  group.position.set(NFZ.x, A.y, NFZ.z);
  const heat = { value: 0 };

  const domeMat = new THREE.ShaderMaterial({
    uniforms: { ...u, uHeat: heat },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
      void main() { vP = normalize(position); vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
      uniform float uTime, uHeat, uThermal;
      ${FOG_GLSL}
      float hexEdge(vec2 p) {
        const vec2 s = vec2(1.0, 1.7320508);
        vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
        vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
        vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
        return max(dot(q, s * 0.5), q.x);
      }
      void main() {
        float fres = pow(1.0 - abs(dot(vN, vV)), 2.4);
        float lat = asin(clamp(vP.y, 0.0, 1.0));
        vec2 uvh = vec2(atan(vP.z, vP.x) * 9.549297, lat * 9.0);
        float hx = smoothstep(0.455, 0.495, hexEdge(uvh)) * (1.0 - smoothstep(0.9, 1.35, lat));
        float scan = exp(-pow((fract(uTime * 0.14) * 1.7 - lat) * 9.0, 2.0));
        float base = 1.0 - smoothstep(0.0, 0.12, lat);
        float k = fres * 0.42 + hx * (0.075 + scan * 0.5) + scan * 0.05 + base * 0.32;
        k *= 0.8 + uHeat * (0.6 + 0.3 * sin(uTime * 5.0));
        vec3 col = mix(vec3(1.0, 0.2, 0.2), vec3(0.34), uThermal);
        gl_FragColor = vec4(col * k * (1.0 - fogFactor(vD)), 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(NFZ.radius, 72, 28, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  dome.renderOrder = 5;
  group.add(dome);

  const concrete = new THREE.MeshStandardMaterial({ color: '#3a4750', roughness: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ color: '#2a3842', roughness: 0.6, metalness: 0.4 });
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    profile.push(new THREE.Vector2(13 * Math.sqrt(0.42 + (t - 0.72) ** 2 * 1.25), t * 46));
  }
  const cooling = new THREE.LatheGeometry(profile, 36);
  concrete.side = THREE.DoubleSide;
  for (const [x, z] of [[-34, -22], [-34, 20], [4, -36]]) {
    const t = new THREE.Mesh(cooling, concrete);
    t.position.set(x, 0, z);
    group.add(t);
  }
  const addBox = (sx: number, sy: number, sz: number, x: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), metal);
    b.position.set(x, sy / 2, z);
    group.add(b);
  };
  addBox(50, 14, 22, 26, 8);
  addBox(20, 24, 18, 14, 34);
  const reactor = new THREE.Mesh(new THREE.SphereGeometry(13, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), concrete);
  reactor.scale.y = 1.5;
  reactor.position.set(48, 6, -24);
  group.add(reactor);
  addBox(28, 6, 28, 48, -24);

  const lights: LightSpec[] = [];
  const at = (x: number, py: number, z: number): [number, number, number] => [NFZ.x + x, A.y + py, NFZ.z + z];
  for (const [x, z] of [[-34, -22], [-34, 20], [4, -36]]) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      lights.push({ pos: at(x + Math.cos(a) * 9.8, 47, z + Math.sin(a) * 9.8), color: '#ff3a3a', size: 5, mode: 1, rate: 0.6 });
    }
  }
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    lights.push({ pos: at(Math.cos(a) * NFZ.radius, 1.2, Math.sin(a) * NFZ.radius), color: '#ff4a4a', size: 4, mode: 2, rate: 0.35, phase: k / 16 });
  }
  for (const [x, z] of [[2, 20], [26, 20], [50, 20], [30, -8], [66, -24], [-14, 2]]) lights.push({ pos: at(x, 8, z), color: '#ffd9a0', size: 6 });
  return { group, lights, structures: [concrete, metal], heat };
}
