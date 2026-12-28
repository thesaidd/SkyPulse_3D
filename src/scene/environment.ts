import * as THREE from 'three';
import { AIRFIELD, CITY } from '../sim/config';
import { generateCity } from '../sim/city';
import { mulberry32 } from '../sim/math';
import { terrainHeight } from '../sim/terrain';
import { FOG_GLSL, HASH_GLSL, type SharedUniforms } from './themes';

const TERRAIN_SIZE = 4200;

export function createSky(u: SharedUniforms): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSkyTop, uSkyMid, uSun, uFogColor;
      uniform float uSunStrength, uStars, uTime;
      ${HASH_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 c = mix(uFogColor, uSkyMid, smoothstep(0.0, 0.22, h));
        c = mix(c, uSkyTop, smoothstep(0.12, 0.65, h));
        vec3 sunDir = normalize(vec3(-0.86, 0.075, -0.32));
        float s = max(dot(d, sunDir), 0.0);
        c += uSun * uSunStrength * (pow(s, 6.0) * 0.28 + pow(s, 90.0) * 0.5 + smoothstep(0.99955, 0.9997, s) * 2.0);
        vec2 g = vec2(atan(d.z, d.x) * 95.0, asin(clamp(d.y, -1.0, 1.0)) * 95.0);
        vec2 id = floor(g);
        float r = hash12(id);
        vec2 o = fract(g) - 0.5 - (vec2(hash12(id + 7.1), hash12(id + 3.7)) - 0.5) * 0.6;
        float star = smoothstep(0.11, 0.0, length(o * vec2(cos(d.y * 1.4), 1.0))) * step(0.955, r);
        star *= 0.55 + 0.45 * sin(uTime * (1.0 + r * 3.0) + r * 60.0);
        c += vec3(0.75, 0.88, 1.0) * star * uStars * smoothstep(0.05, 0.35, d.y);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Topografik zemin: neon ızgara, eş yükselti eğrileri, trafik akan sokaklar ve radar dalgası. */
export function createTerrain(u: SharedUniforms): THREE.Mesh {
  const seg = 300;
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...u,
      uCity: { value: new THREE.Vector4(CITY.x, CITY.z, CITY.radius, CITY.pitch) },
      uTower: { value: new THREE.Vector2(AIRFIELD.tower.x, AIRFIELD.tower.z) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN; varying float vD;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normal;
        vec4 mv = viewMatrix * w; vD = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN; varying float vD;
      uniform vec3 uGround, uGroundHigh, uWater, uGrid, uContour, uStreet, uSun;
      uniform float uGridStrength, uTime, uSweep, uSunStrength, uThermal;
      uniform vec4 uCity; uniform vec2 uTower;
      ${FOG_GLSL}
      ${HASH_GLSL}
      float gridLine(vec2 p, float cell, float px) {
        vec2 f = max(fwidth(p), 1e-4);
        vec2 d = abs(fract(p / cell - 0.5) - 0.5) * cell;
        vec2 l = 1.0 - smoothstep(f * px * 0.2, f * (px * 0.2 + 0.85), d);
        l *= 1.0 - smoothstep(cell * 0.12, cell * 0.45, f);
        return max(l.x, l.y);
      }
      // Bir sokak hattı boyunca akan araç farları.
      vec3 cars(float across, float along, float lineId) {
        float w = max(fwidth(along), fwidth(across));
        if (w > 3.0) return vec3(0.0);
        float dir = across > 0.0 ? 1.0 : -1.0;
        float speed = 7.0 + 5.0 * hash12(vec2(lineId, dir));
        float s = along * dir - uTime * speed;
        float id = floor(s / 13.0);
        float on = step(0.52, hash12(vec2(id, lineId * 1.7 + dir)));
        float q = (fract(s / 13.0) - 0.5) * 13.0;
        float g = exp(-(q * q) * 1.1 - pow(abs(across) - 1.7, 2.0) * 2.6);
        vec3 col = dir > 0.0 ? vec3(1.0, 0.93, 0.8) : vec3(1.0, 0.16, 0.1);
        return mix(col, vec3(0.8), uThermal) * g * on * 1.7 * (1.0 - smoothstep(1.2, 3.0, w));
      }
      void main() {
        vec3 n = normalize(vN);
        float land = smoothstep(-0.6, 0.4, vW.y);
        float hi = smoothstep(4.0, 105.0, vW.y);
        vec3 c = mix(uGround, uGroundHigh, hi);
        float lit = clamp(dot(n, normalize(vec3(-0.8, 0.45, -0.35))), 0.0, 1.0);
        c *= 0.55 + lit * 1.25;

        vec2 rel = vW.xz - uCity.xy;
        float cd = length(rel);
        float city = 1.0 - smoothstep(uCity.z * 0.9, uCity.z * 1.08, cd);
        float grid = gridLine(vW.xz, 50.0, 1.0) * 0.45 + gridLine(vW.xz, 250.0, 1.6);
        c += uGrid * grid * uGridStrength * (1.0 - city * 0.92) * land * (0.55 + 0.45 * hi);

        float fh = max(fwidth(vW.y), 1e-4);
        float ch = abs(fract(vW.y / 11.0 - 0.5) - 0.5) * 11.0;
        float contour = (1.0 - smoothstep(fh * 0.4, fh * 1.6, ch)) * (1.0 - smoothstep(2.0, 6.0, fh));
        c += uContour * contour * 0.55 * smoothstep(5.0, 14.0, vW.y);

        // Şehir sokakları.
        vec2 lane = (fract(rel / uCity.w + 0.5) - 0.5) * uCity.w;
        vec2 lineId = floor(rel / uCity.w + 0.5);
        vec2 aw = fwidth(rel);
        vec2 st = 1.0 - smoothstep(vec2(3.6) , vec2(4.8) + aw, abs(lane));
        float street = max(st.x, st.y);
        float pool = 0.35 + 0.65 * exp(-pow(abs(fract((st.x > st.y ? rel.y : rel.x) / 12.0) - 0.5) * 3.6, 2.0));
        vec3 sc = uStreet * street * pool * 0.32;
        sc += cars(lane.x, rel.y, lineId.x) * st.x * (1.0 - st.y);
        sc += cars(lane.y, rel.x, lineId.y + 91.0) * st.y * (1.0 - st.x);
        c += sc * city * land * (0.45 + 0.75 * exp(-cd * cd / (uCity.z * uCity.z * 0.4)));

        // Deniz: yavaş dalgalar ve ufuk yansıması.
        vec2 wp = vW.xz * 0.05;
        float wave = sin(wp.x * 1.7 + uTime * 0.5 + sin(wp.y * 2.3)) * sin(wp.y * 2.9 - uTime * 0.38 + wp.x);
        vec3 view = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(view.y, 0.0), 4.0);
        vec3 sea = uWater + uFogColor * fres * 0.5 + uSun * uSunStrength * 0.1 * smoothstep(0.75, 1.0, wave) * fres;
        sea += uGrid * gridLine(vW.xz, 250.0, 1.0) * uGridStrength * 0.25;
        c = mix(sea, c, land);
        float shore = 1.0 - smoothstep(0.0, fh * 1.8, abs(vW.y));
        c += uGrid * shore * 0.7 * (1.0 - uThermal);

        // Kule radarının yayılan dalgası.
        float rd = distance(vW.xz, uTower);
        float front = uSweep * 1900.0;
        float ring = smoothstep(front - 130.0, front, rd) * step(rd, front);
        c += uGrid * ring * ring * 0.16 * (1.0 - uSweep) * (1.0 - uThermal);

        gl_FragColor = vec4(applyFog(c, vD), 1.0);
      }`,
  });
  return new THREE.Mesh(geo, mat);
}

/** Prosedürel cepheli şehir; tek çizim çağrısında örneklenmiş bloklar. */
export function createCity(u: SharedUniforms): { mesh: THREE.InstancedMesh; beacons: THREE.Vector3[] } {
  const buildings = generateCity();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(buildings.flatMap((b) => [b.w, b.h, b.d])), 3));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(buildings.map((b) => b.seed)), 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      attribute vec3 aSize; attribute float aSeed;
      varying vec3 vP; varying vec3 vN; varying vec3 vSize; varying float vSeed; varying float vD; varying vec3 vView;
      void main() {
        vSize = aSize; vSeed = aSeed; vN = normal; vP = position * aSize;
        vec4 w = instanceMatrix * vec4(position, 1.0);
        vView = cameraPosition - w.xyz;
        vec4 mv = viewMatrix * w; vD = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vSize; varying float vSeed; varying float vD; varying vec3 vView;
      uniform vec3 uBuilding, uBuildingTop, uEdge, uWindowWarm, uWindowCool, uStreet, uSun;
      uniform float uWindowStrength, uTime, uThermal, uSunStrength;
      ${FOG_GLSL}
      ${HASH_GLSL}
      void main() {
        bool roof = vN.y > 0.5;
        float hn = clamp(vP.y / 90.0, 0.0, 1.0);
        float side = roof ? 0.9 : (abs(vN.x) > 0.5 ? 0.72 : 1.0);
        vec3 c = mix(uBuilding, uBuildingTop, hn * 0.8 + (roof ? 0.2 : 0.0)) * side;
        c += uSun * uSunStrength * 0.1 * max(dot(vN, normalize(vec3(-0.86, 0.1, -0.32))), 0.0) * (0.3 + hn);

        vec2 f; vec2 half_;
        if (roof) { f = vP.xz; half_ = vSize.xz * 0.5; }
        else if (abs(vN.x) > 0.5) { f = vec2(vP.z, vP.y); half_ = vec2(vSize.z * 0.5, vSize.y); }
        else { f = vec2(vP.x, vP.y); half_ = vec2(vSize.x * 0.5, vSize.y); }

        if (!roof) {
          vec2 cell = vec2(2.1, 2.5);
          vec2 g = (f + vec2(half_.x, 0.0)) / cell;
          vec2 id = floor(g);
          vec2 q = fract(g);
          vec2 aa = fwidth(g);
          float w = max(aa.x, aa.y);
          vec2 m = smoothstep(vec2(0.2), vec2(0.2) + aa, q) * (1.0 - smoothstep(vec2(0.78) - aa, vec2(0.78), q));
          float face = dot(vN, vec3(3.0, 0.0, 7.0));
          float r = hash12(id + vec2(vSeed * 311.0, face));
          float fl = hash12(vec2(id.y, vSeed * 97.0));
          float on = step(0.66 - 0.22 * step(0.82, fl), r);
          float flicker = 0.92 + 0.08 * sin(uTime * 0.7 + r * 90.0);
          vec3 tint = mix(uWindowWarm, uWindowCool, step(0.7, fract(vSeed * 13.7 + r * 0.25)));
          float bright = (0.35 + 0.9 * fract(r * 17.0)) * flicker;
          float detail = m.x * m.y * on * bright;
          float lod = smoothstep(0.35, 1.1, w);
          c += tint * uWindowStrength * mix(detail, 0.05 + 0.05 * r, lod) * step(1.0, vP.y);
          c += uStreet * 0.1 * exp(-vP.y * 0.38) * smoothstep(8.0, 24.0, vSize.y) * (1.0 - uThermal);
        }
        // Siluet kenarları: tepeye doğru parlayan neon çizgi.
        vec2 e = roof ? half_ - abs(f) : vec2(half_.x - abs(f.x), half_.y - f.y);
        vec2 ew = max(fwidth(f), vec2(1e-3));
        float ex = 1.0 - smoothstep(ew.x * 0.5, ew.x * 1.6 + 0.08, e.x);
        float ey = 1.0 - smoothstep(ew.y * 0.5, ew.y * 1.6 + 0.08, e.y);
        float edge = roof ? max(ex, ey) : max(ex * 0.35 * smoothstep(0.0, vSize.y, f.y), ey);
        float tall = smoothstep(14.0, 60.0, vSize.y);
        c += uEdge * edge * (0.05 + 0.8 * tall) * (1.0 - 0.5 * uThermal);

        gl_FragColor = vec4(applyFog(c, vD), 1.0);
      }`,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, buildings.length);
  const m = new THREE.Matrix4();
  buildings.forEach((b, i) => {
    m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z);
    mesh.setMatrixAt(i, m);
  });
  mesh.frustumCulled = false;

  const beacons = buildings.filter((b) => b.h > 58).map((b) => new THREE.Vector3(b.x, b.y + b.h + 1.2, b.z));
  return { mesh, beacons };
}

export interface LightSpec {
  pos: THREE.Vector3 | [number, number, number];
  color: string;
  size: number;
  /** 0: sabit, 1: yanıp söner, 2: sıralı flaş (yaklaşma ışıkları). */
  mode?: 0 | 1 | 2;
  rate?: number;
  phase?: number;
}

/** Tüm nokta ışıklar (pist, engel, yol) tek nokta bulutunda. */
export function createLightField(u: SharedUniforms, lights: LightSpec[]): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const pos: number[] = [];
  const col: number[] = [];
  const par: number[] = [];
  const c = new THREE.Color();
  for (const l of lights) {
    const p = l.pos instanceof THREE.Vector3 ? l.pos.toArray() : l.pos;
    pos.push(...p);
    c.set(l.color);
    col.push(c.r, c.g, c.b);
    par.push(l.size, l.mode ?? 0, l.rate ?? 1, l.phase ?? 0);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aParam', new THREE.Float32BufferAttribute(par, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute vec4 aParam;
      uniform float uTime, uPixel, uThermal;
      varying vec3 vC; varying float vA;
      ${FOG_GLSL}
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = length(mv.xyz);
        float t = fract(uTime * aParam.z + aParam.w);
        float k = 1.0;
        if (aParam.y > 1.5) k = 0.12 + 2.4 * exp(-pow((t - 0.5) * 16.0, 2.0));
        else if (aParam.y > 0.5) k = 0.08 + 1.5 * smoothstep(0.5, 0.42, abs(t - 0.5) * 2.0);
        vC = mix(aColor, vec3(0.7), uThermal) * k;
        float px = aParam.x * uPixel / d;
        vA = (1.0 - fogFactor(d)) * clamp(px / 1.6, 0.25, 1.0);
        gl_PointSize = clamp(px, 1.6, 64.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC; varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 5.0) + smoothstep(0.35, 0.1, r) * 0.8;
        gl_FragColor = vec4(vC * a * vA * (1.0 - smoothstep(0.85, 1.0, r)), 1.0);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/** Şehir dışı yol ağının kesik ışıkları: havalimanı, liman ve vadi bağlantıları. */
export function roadLights(): LightSpec[] {
  const rnd = mulberry32(11);
  const routes: Array<Array<[number, number]>> = [
    [[-180, 60], [-330, 210], [-430, 318]],
    [[-210, -200], [-480, -120], [-820, 60], [-1100, 40]],
    [[120, -470], [150, -760], [60, -1100]],
    [[450, -60], [720, 40], [960, -80]],
    [[230, 200], [180, 480], [150, 640]],
    [[180, 480], [260, 420]],
  ];
  const out: LightSpec[] = [];
  for (const r of routes) {
    const curve = new THREE.CatmullRomCurve3(r.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const n = Math.floor(curve.getLength() / 13);
    for (const p of curve.getSpacedPoints(n)) {
      const y = terrainHeight(p.x, p.z);
      if (y < 0.5) continue;
      out.push({ pos: [p.x + (rnd() - 0.5), y + 1.4, p.z], color: '#ff9a3d', size: 2.1 });
    }
  }
  return out;
}
