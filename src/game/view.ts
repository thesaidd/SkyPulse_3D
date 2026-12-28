/** Oyunun Three.js sahnesi. Durumu Game'den okur, asla değiştirmez. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildDrone, buildLeader, buildWingman, type Craft3D } from './aircraft';
import type { MapDef } from './maps';
import { JAM_R, RADAR_R, type Craft, type Game, type GameEvent, type Target, type Vec } from './sim';
import { glowTexture, smokeTexture } from './textures';
import { air, airy, boat, createSky, World } from './world';

export type CameraMode = 'takip' | 'burun' | 'kanat' | 'kus';
type Node3 = 'us' | 'lider' | 'kanat';

const C_LEAD = '#1f9d92';
const C_WING = '#d9641c';
const LINK_N = 26;
const LINK_BASE = new THREE.Color('#ffe9a8');
const LINK_WING = new THREE.Color('#ff9a4a');
const CELL_ON = [0.02, 0.56, 0.48, 0.3];
const CELL_OFF = [1, 0.64, 0.05, 0.08];
const CELL_V = 25;
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const rnd = () => Math.random() - 0.5;

/** Son rötuş: hafif kontrast, köşe kararması ve film greni. */
const Grade = {
  uniforms: { tDiffuse: { value: null }, t: { value: 0 } },
  vertexShader: `varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse; uniform float t;
    void main(){ vec3 c=texture2D(tDiffuse,u).rgb; vec2 p=u-.5;
      float l=dot(c,vec3(.299,.587,.114)); c=mix(vec3(l),c,1.06); c=mix(c,c*c*(3.-2.*c),.22);
      c*=1.-dot(p,p)*.42; c+=(fract(sin(dot(u*917.+fract(t),vec2(12.9,78.2)))*43758.5)-.5)*.016;
      gl_FragColor=vec4(c,1.); }`,
};

/** Tek çizim çağrılı parçacık havuzu: patlama, duman, bağ sinyali. */
class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private base: Float32Array;
  private head = 0;
  constructor(private n: number, tex: THREE.Texture, additive: boolean, readonly gravity: number, private grow: number, gain: number) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.siz = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.base = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { t: { value: tex }, k: { value: 500 }, gain: { value: gain } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float k; varying vec4 c; varying float r;
        void main(){ c=aCol; r=fract(position.x*.13+aSize*.7)*6.28; vec4 m=modelViewMatrix*vec4(position,1.); c.a*=smoothstep(6.,30.,-m.z); gl_PointSize=min(aSize*k/-m.z,420.); gl_Position=projectionMatrix*m; }`,
      fragmentShader: `uniform sampler2D t; uniform float gain; varying vec4 c; varying float r;
        void main(){ vec2 p=gl_PointCoord-.5; p=mat2(cos(r),sin(r),-sin(r),cos(r))*p; if(dot(p,p)>.25) discard; vec4 x=texture2D(t,p+.5); gl_FragColor=vec4(c.rgb*x.rgb*gain,c.a*x.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
  }
  setScale(k: number) { (this.points.material as THREE.ShaderMaterial).uniforms.k.value = k; }
  add(p: Vec, v: [number, number, number], color: THREE.Color, size: number, life: number): void {
    const i = this.head;
    this.head = (i + 1) % this.n;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set(v, i * 3);
    this.col.set([color.r, color.g, color.b, 1], i * 4);
    this.base[i] = size; this.life[i] = this.max[i] = life;
  }
  update(dt: number, wind: [number, number]): void {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.siz[i] = 0; continue; }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.max[i]), drag = 1 - Math.min(1, dt * 1.3);
      this.vel[i * 3 + 1] -= this.gravity * dt;
      for (let k = 0; k < 3; k++) { this.vel[i * 3 + k] *= drag; this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; }
      this.pos[i * 3] += wind[0] * dt * (1 - t);
      this.pos[i * 3 + 2] += wind[1] * dt * (1 - t);
      this.siz[i] = this.base[i] * (1 + this.grow * (1 - t));
      this.col[i * 4 + 3] = Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 14 + 0.3);
    }
    for (const a of Object.values(this.points.geometry.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface TargetView { root: THREE.Group; kind: Target['kind']; dome?: THREE.Mesh; spin?: THREE.Object3D; mast?: THREE.Object3D; beam: THREE.Mesh; wreck: boolean }

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.6, 9000);
  mode: CameraMode = 'takip';
  pip = true;
  menu = true;
  private scene = new THREE.Scene();
  private pipCam = new THREE.PerspectiveCamera(46, 1.6, 0.6, 6000);
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private flash = new THREE.PointLight('#ffb066', 0, 420, 1.6);
  private world: World;
  private props = new THREE.Group();
  private leader: Craft3D;
  private wing: Craft3D;
  private drones: Craft3D[] = [];
  private targetViews = new Map<number, TargetView>();
  private glow = glowTexture();
  private fire: Particles;
  private smoke: Particles;
  private links: THREE.Points;
  private pulses: { from: Node3; to: Node3; t: number; dur: number }[] = [];
  private crates: { o: THREE.Group; to: Vec; t: number; from: Vec }[] = [];
  private cells: THREE.Mesh<THREE.BufferGeometry> | null = null;
  private zone: THREE.Mesh;
  private pointer: THREE.Mesh;
  private sky = createSky();
  private skyScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private grade: ShaderPass | null = null;
  private snow: THREE.Points;
  private map: MapDef | null = null;
  private shake = 0;
  private time = 0;
  private camPos = new THREE.Vector3(0, 200, 300);
  private camLook = new THREE.Vector3();
  private camRoll = 0;
  private cellObj = -1;
  private ratio: number;
  private slow = 0;
  private pointScale = 500;
  private w = 1;
  private h = 1;
  readonly lite: boolean;

  constructor(canvas: HTMLCanvasElement) {
    this.lite = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.ratio = Math.min(devicePixelRatio, this.lite ? 1.5 : 1.75);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.world = new World(this.lite);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(this.lite ? 1536 : 3072);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW; sc.right = sc.top = SHADOW; sc.near = 50; sc.far = 2400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.flash, this.world.group, this.props, this.sky.mesh);
    this.scene.fog = new THREE.FogExp2('#fff', 0.0005);

    this.leader = buildLeader(C_LEAD);
    this.wing = buildWingman(C_WING);
    this.scene.add(this.leader.root, this.wing.root);

    this.fire = new Particles(700, this.glow, true, 5, 0.9, 1.5);
    this.smoke = new Particles(700, smokeTexture(), false, -2.4, 2.4, 1);
    this.scene.add(this.smoke.points, this.fire.points);

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINK_N * 2 * 3), 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(LINK_N * 2 * 3), 3));
    this.links = new THREE.Points(lg, new THREE.PointsMaterial({ size: 3, map: this.glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.links.frustumCulled = false;
    this.scene.add(this.links);

    this.zone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0), this.wallMaterial('#ffd23f', 0.17));
    this.pointer = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 260, 16, 1, true).translate(0, 130, 0), this.wallMaterial('#ffffff', 0.5));
    this.zone.visible = this.pointer.visible = false;
    this.scene.add(this.zone, this.pointer);

    const sn = this.lite ? 1600 : 4200, sp = new Float32Array(sn * 3);
    for (let i = 0; i < sn * 3; i++) sp[i] = Math.random() * 200;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, map: { value: this.glow } },
      vertexShader: `uniform float t; varying float a; void main(){ vec3 p=position+vec3(-t*17.+sin(t+position.y)*2.,-t*11.,t*21.)-cameraPosition; p=mod(p,200.)-100.; float l=length(p); a=smoothstep(100.,45.,l)*smoothstep(1.,7.,l);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+cameraPosition,1.); gl_PointSize=clamp(120./l,1.2,7.); }`,
      fragmentShader: `uniform sampler2D map; varying float a; void main(){ gl_FragColor=vec4(.82,.88,.96,a*.6*texture2D(map,gl_PointCoord).a);
        #include <colorspace_fragment>
      }`,
    }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);

    if (!this.lite) {
      const c = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
      c.addPass(new RenderPass(this.scene, this.camera));
      c.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.7, 1.35));
      c.addPass(new OutputPass());
      this.grade = new ShaderPass(Grade);
      c.addPass(this.grade);
      this.composer = c;
    }
    this.resize();
  }

  private wallMaterial(color: string, o: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(color) }, o: { value: o } },
      vertexShader: `varying float y; void main(){ y=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float y; uniform vec3 c; uniform float o; void main(){ gl_FragColor=vec4(c,pow(1.-y,3.)*o);
        #include <colorspace_fragment>
      }`,
    });
  }

  resize(): void {
    this.w = innerWidth; this.h = innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.w, this.h, false);
    this.composer?.setPixelRatio(this.ratio);
    this.composer?.setSize(this.w, this.h);
    this.camera.aspect = this.w / this.h;
    this.setFov(this.baseFov);
  }
  private get baseFov() { return this.w < this.h ? 72 : 56; }
  private setFov(f: number): void {
    this.camera.fov = f;
    this.camera.updateProjectionMatrix();
    this.pointScale = (this.h * this.ratio) / (2 * Math.tan((f * Math.PI) / 360));
    this.fire.setScale(this.pointScale);
    this.smoke.setScale(this.pointScale);
  }

  // ---------- Dünya kurulumu ----------

  loaded(map: MapDef): boolean { return this.map === map; }

  load(map: MapDef): void {
    if (this.map === map) return this.resetActors();
    this.map = map;
    const L = map.look, dir = new THREE.Vector3(...L.sunDir).normalize();
    this.sun.color.set(L.sun);
    this.sun.intensity = L.sunPower;
    this.hemi.color.set(L.hemi);
    this.hemi.groundColor.set(L.hemiGround);
    this.hemi.intensity = L.hemiPower;
    (this.scene.fog as THREE.FogExp2).color.set(L.skyLow);
    (this.scene.fog as THREE.FogExp2).density = L.fog;
    this.renderer.toneMappingExposure = L.exposure;
    air.uSunD.value.copy(dir);
    air.uSunC.value.set(L.sun).multiplyScalar(L.sunPower / 4);
    air.uHaze.value.set(L.skyLow);
    // Güneşin karşısındaki ufuk daha soğuktur; güneş alçaldıkça fark artar.
    air.uCool.value.set(L.skyLow).lerp(new THREE.Color(L.skyTop), 0.1 + 0.5 * (1 - Math.min(1, dir.y * 1.9)));
    const u = this.sky.mat.uniforms;
    u.top.value.set(L.skyTop);
    u.cover.value = L.clouds;
    u.stars.value = L.stars;
    u.aur.value = L.snow ? 1 : 0;
    this.snow.visible = L.snow;
    this.world.build(map);
    // Gökyüzünün kendisi ortam ışığı ve yansıma kaynağıdır.
    this.skyScene.add(this.sky.mesh);
    u.disc.value = 0;
    this.env?.dispose();
    this.env = this.pmrem.fromScene(this.skyScene, 0, 1, 300);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.75;
    u.disc.value = 1;
    this.scene.add(this.sky.mesh);
    this.resetActors();
  }

  private resetActors(): void {
    this.props.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.props.clear();
    this.targetViews.clear();
    this.crates = [];
    this.pulses = [];
    this.drones = [];
    this.cells = null;
    this.cellObj = -1;
    this.camPos.set(0, 9e3, 0);
  }

  // ---------- Hedefler ----------

  private makeTarget(t: Target): TargetView {
    const root = new THREE.Group(), hard = t.kind === 'jammer' || t.kind === 'radar', sea = this.map!.height(t.x, t.z) < 1;
    root.position.set(t.x, sea ? 0 : t.y - (hard ? 14 : 2), t.z);
    const S = (color: string, roughness = 0.75, metalness = 0, emissive = '#000') => airy(new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive }));
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = root) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = true;
      p.add(o);
      return o;
    };
    const person = (x: number, z: number, coat: string) => {
      add(new THREE.CapsuleGeometry(0.27, 0.62, 4, 10), S(coat), x, 1.15, z);
      add(new THREE.CylinderGeometry(0.17, 0.15, 0.8, 8), S('#2b3038'), x, 0.4, z);
      add(new THREE.SphereGeometry(0.17, 12, 10), S('#b98a68'), x, 1.85, z);
    };
    let dome: THREE.Mesh | undefined, spin: THREE.Object3D | undefined, mast: THREE.Object3D | undefined;
    if (t.kind === 'survivor') {
      if (sea) root.add(boat(S('#e4e2da', 0.5), S('#8a3a2a')));
      else {
        const tent = new THREE.CylinderGeometry(1.9, 1.9, 4.6, 3, 1).rotateX(Math.PI / 2).scale(1, 0.95, 1);
        add(tent, S('#c65a1e'), 0, 0.8, 0);
        add(new THREE.BoxGeometry(3.4, 0.04, 2), S('#d8d23c'), 4.4, 0.06, 1.6);
        person(3, -1.4, '#c23b22');
      }
    } else if (t.kind === 'aid') {
      add(new THREE.CylinderGeometry(9, 9, 0.3, 48), S('#8f8e89', 0.95), 0, 0.15, 0);
      add(new THREE.BoxGeometry(11, 0.06, 2.6), S('#c9352a'), 0, 0.34, 0);
      add(new THREE.BoxGeometry(2.6, 0.06, 11), S('#c9352a'), 0, 0.34, 0);
      for (const [x, z] of [[14, 2], [14, -6], [-13, 7]]) {
        add(new THREE.BoxGeometry(6, 2.1, 4.4), S('#e6e3d8'), x, 1, z);
        add(new THREE.CylinderGeometry(2.6, 2.6, 6.2, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.5, 1), S('#d9d5c8'), x, 2.65, z);
      }
      person(10, 0, '#2f6f9e'); person(10.8, 1.6, '#c98a22'); person(-9.6, 3, '#5a6b46');
    } else {
      const olive = S('#59604a'), steel = S('#6c7377', 0.45, 0.6), dark = S('#1e2225', 0.6, 0.3);
      add(new THREE.BoxGeometry(15, 0.8, 15), S('#8b8982', 0.95), 0, 0.2, 0);
      add(new THREE.BoxGeometry(7.6, 3, 3), olive, -2, 2.3, 4);
      add(new THREE.BoxGeometry(2.6, 1.7, 2.2), steel, 4.6, 1.5, 4.4);
      for (const x of [-6, 6]) for (const z of [-6, 6]) add(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), steel, x * 1.15, 1.6, z * 1.15);
      mast = new THREE.Group();
      root.add(mast);
      const H = 22;
      for (const [x, z] of [[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]]) {
        const leg = add(new THREE.CylinderGeometry(0.09, 0.13, H, 6), steel, x * 0.72, H / 2, z * 0.72 - 2, mast);
        leg.rotation.set(-z * 0.03, 0, x * 0.03);
      }
      for (let i = 0; i < 9; i++) for (const r of [0, Math.PI / 2]) for (const s of [-1, 1]) {
        const w = 2.2 * (1 - i / 14), b = add(new THREE.CylinderGeometry(0.045, 0.045, Math.hypot(w, 2.3), 5), steel, 0, 1.6 + i * 2.35, -2, mast);
        b.rotation.set(0, r, s * Math.atan2(w, 2.3), 'YXZ');
        b.translateZ(s * w * 0.4);
      }
      spin = new THREE.Group();
      spin.position.set(0, H + 0.6, -2);
      mast.add(spin);
      if (t.kind === 'radar') {
        const d = add(new THREE.CylinderGeometry(9, 9, 2.8, 30, 1, true, -0.42, 0.84), S('#a7aca6', 0.5, 0.3), 0, 1.6, -8.4, spin);
        (d.material as THREE.Material).side = THREE.DoubleSide;
        add(new THREE.BoxGeometry(0.3, 0.3, 3), dark, 0, 0.7, 0.9, spin);
        add(new THREE.BoxGeometry(0.9, 0.7, 0.5), dark, 0, 1.2, 2.3, spin);
      } else for (let i = 0; i < 6; i++) {
        const a = new THREE.Group();
        a.rotation.y = (i * Math.PI) / 3;
        spin.add(a);
        add(new THREE.BoxGeometry(0.85, 2.7, 0.24), S('#c9cbc6', 0.6), 0, i % 2 ? 0.4 : -1.8, 1.25, a);
      }
      add(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(9, 0.4, 0.2) }), 0, 3.4, 0, spin);
      const r = t.kind === 'radar' ? RADAR_R : JAM_R * 0.55;
      dome = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 200, 96, 1, true).translate(0, 60, 0), this.wallMaterial(t.kind === 'radar' ? '#ff2d20' : '#b04be0', t.kind === 'radar' ? 0.2 : 0.12));
      root.add(dome);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 130, 10, 1, true).translate(0, 65, 0), this.wallMaterial(t.kind === 'survivor' ? '#ffd23f' : t.kind === 'aid' ? '#6fe0ff' : '#ff3b30', 0.5));
    root.add(beam);
    this.props.add(root);
    return { root, kind: t.kind, dome, spin, mast, beam, wreck: false };
  }

  private syncTargets(g: Game): void {
    for (const t of g.targets) {
      let v = this.targetViews.get(t.id);
      if (!v) this.targetViews.set(t.id, (v = this.makeTarget(t)));
      const known = t.kind !== 'survivor' || t.found;
      v.beam.visible = known && !t.done && (t.marked || t.found);
      if (v.spin && !t.done) v.spin.rotation.y = t.kind === 'radar' ? this.time * 1.4 : 0;
      // Kayıplar yerlerini turuncu işaret dumanıyla belli eder.
      if (t.kind === 'survivor' && !t.done && Math.random() < 0.16) this.smoke.add({ x: t.x + 5, y: Math.max(1, t.y), z: t.z }, [rnd(), 5, rnd()], new THREE.Color(1, 0.34, 0.06), 2.2, 5);
      if (t.done && v.dome && !v.wreck) {
        v.wreck = true;
        v.dome.visible = false;
        v.spin!.visible = false;
        v.mast!.rotation.z = 1.25;
        v.mast!.position.y = 1;
        v.root.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) o.material.color.multiplyScalar(0.22); });
      }
      if (v.wreck && Math.random() < 0.3) {
        this.smoke.add({ x: t.x + rnd() * 5, y: t.y - 11, z: t.z + rnd() * 5 }, [rnd() * 2, 8, rnd() * 2], new THREE.Color(0.05, 0.05, 0.055), 6, 6);
        this.fire.add({ x: t.x + rnd() * 6, y: t.y - 12, z: t.z + rnd() * 6 }, [0, 5, 0], new THREE.Color(1, 0.3, 0.05), 3, 0.6);
      }
    }
    while (this.drones.length < g.drones.length) {
      const d = buildDrone();
      d.root.scale.setScalar(1.25);
      this.props.add(d.root);
      this.drones.push(d);
    }
    this.drones.forEach((v, i) => {
      const d = g.drones[i];
      v.root.visible = !!d;
      if (!d) return;
      this.place(v.root, d);
      v.update(this.time + i, 0, 0, 0);
      if (d.jam > 0) v.root.rotation.z += Math.sin(this.time * 50) * 0.5;
    });

    const o = g.objective;
    const zoned = !!o && (o.type === 'scan' || o.type === 'sar') && g.nextObj <= 0;
    this.zone.visible = zoned;
    if (zoned && 'r' in o!) { this.zone.position.set(o.x, Math.max(-5, this.map!.height(o.x, o.z) - 25), o.z); this.zone.scale.set(o.r, 110, o.r); }
    if (this.cells && (!g.cells.length || this.cellObj !== g.objIndex)) { this.props.remove(this.cells); this.cells.geometry.dispose(); this.cells = null; }
    if (g.cells.length) {
      if (!this.cells) {
        this.cellObj = g.objIndex;
        // Her kare 5 × 5 noktayla araziye yatırılır; binalar ve ağaçlar üstünde kalır.
        const pos: number[] = [], idx: number[] = [];
        g.cells.forEach((c, n) => {
          for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
            const x = c.x + (i / 4 - 0.5) * 35.4, z = c.z + (j / 4 - 0.5) * 35.4;
            pos.push(x, Math.max(0, this.map!.height(x, z)) + 1.2, z);
            if (i < 4 && j < 4) { const a = n * CELL_V + j * 5 + i; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
          }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.cells.length * CELL_V * 4), 4));
        geo.setIndex(idx);
        this.cells = new THREE.Mesh(geo, airy(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })));
        this.props.add(this.cells);
      }
      const col = this.cells.geometry.attributes.color as THREE.BufferAttribute;
      g.cells.forEach((c, n) => { const q = c.done ? CELL_ON : CELL_OFF; for (let i = 0; i < CELL_V; i++) col.setXYZW(n * CELL_V + i, q[0], q[1], q[2], q[3]); });
      col.needsUpdate = true;
    }
    const sel = g.target(g.selected) ?? g.point;
    this.pointer.visible = !!sel;
    if (sel) this.pointer.position.set(sel.x, g.ground(sel.x, sel.z), sel.z);
  }

  private place(o: THREE.Object3D, c: Craft): void {
    o.position.set(c.x, c.y, c.z);
    o.rotation.order = 'YXZ';
    o.rotation.set(c.pitch, -c.hdg, -c.bank);
  }

  // ---------- Olaylar ----------

  handle(e: GameEvent, g: Game): void {
    if (e.type === 'pulse') this.pulses.push({ from: e.from, to: e.to, t: 0, dur: e.dur });
    if (e.type === 'boom') {
      this.shake = Math.max(this.shake, Math.min(1, 240 / tmp.set(e.at.x, e.at.y, e.at.z).distanceTo(this.camera.position)));
      this.flash.position.set(e.at.x, e.at.y + 6, e.at.z);
      this.flash.intensity = 26000;
      for (let i = 0; i < 90; i++) {
        const v: [number, number, number] = [rnd() * 60, Math.random() * 46, rnd() * 60];
        this.fire.add(e.at, v, new THREE.Color(0.8, 0.16 + Math.random() * 0.26, 0.02), 4 + Math.random() * 9, 0.35 + Math.random() * 0.8);
        if (i % 3) this.smoke.add(e.at, [v[0] * 0.5, v[1] * 0.7, v[2] * 0.5], new THREE.Color().setScalar(0.04 + Math.random() * 0.09), 11, 3 + Math.random() * 4);
        if (i % 3 === 0) this.fire.add(e.at, [rnd() * 170, 30 + Math.random() * 90, rnd() * 170], new THREE.Color(1, 0.55, 0.15), 0.5, 1.3);
      }
      // Yer boyunca açılan toz halkası.
      for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.28; this.smoke.add({ x: e.at.x, y: e.at.y - 9, z: e.at.z }, [Math.cos(a) * 52, 3, Math.sin(a) * 52], new THREE.Color(0.42, 0.36, 0.28), 8, 3); }
    }
    if (e.type === 'zap') for (let i = 0; i < 40; i++) {
      this.fire.add(e.at, [rnd() * 40, rnd() * 40, rnd() * 40], new THREE.Color(0.35, 0.75, 1), 1.6, 0.6);
      if (i % 3 === 0) this.smoke.add(e.at, [rnd() * 9, -12, rnd() * 9], new THREE.Color(0.1, 0.1, 0.11), 4, 3);
    }
    if (e.type === 'found' || e.type === 'mark') for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.fire.add(e.at, [Math.cos(a) * 34, 8, Math.sin(a) * 34], new THREE.Color(e.type === 'mark' ? '#ff4a30' : '#ffc23f'), 2.4, 0.9);
    }
    if (e.type === 'drop') {
      const t = g.target(e.target!)!, o = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.5, 1.9), airy(new THREE.MeshStandardMaterial({ color: '#8c6a44', roughness: 0.85 })));
      const strap = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.55, 0.3), airy(new THREE.MeshStandardMaterial({ color: '#c9352a' })));
      const chute = new THREE.Group();
      chute.name = 'chute';
      const canopy = new THREE.SphereGeometry(4.2, 24, 8, 0, Math.PI * 2, 0, 1.25), cp = canopy.attributes.position, cc = new Float32Array(cp.count * 3);
      for (let i = 0; i < cp.count; i++) { const s = Math.floor((i % 25) / 3) % 2; cc.set(s ? [0.82, 0.8, 0.74] : [0.72, 0.16, 0.05], i * 3); }
      canopy.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      const dome = new THREE.Mesh(canopy.scale(1, 0.72, 1), airy(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })));
      dome.position.y = 5.6;
      const ln: number[] = [];
      for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; ln.push(0, 0.8, 0, Math.cos(a) * 3.98, 6.55, Math.sin(a) * 3.98); }
      chute.add(dome, new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ln, 3)), new THREE.LineBasicMaterial({ fog: false, color: '#d8d6cc' })));
      box.castShadow = dome.castShadow = true;
      o.add(box, strap, chute);
      this.props.add(o);
      this.crates.push({ o, from: e.at, to: { x: t.x + 4, y: Math.max(1, t.y), z: t.z + 4 }, t: 0 });
    }
  }

  // ---------- Kare ----------

  render(g: Game, dt: number, pipRect: DOMRect | null): void {
    this.time += dt;
    this.adapt(dt);
    air.uTime.value = this.time;
    (this.snow.material as THREE.ShaderMaterial).uniforms.t.value = this.time;
    const l = g.leader, w = g.wing, wind = g.map.wind;

    this.place(this.leader.root, l);
    this.place(this.wing.root, w);
    this.wing.root.visible = g.wingAlive;
    this.leader.update(this.time, l.bank, l.pitch, THREE.MathUtils.clamp(l.bank, -1, 1));
    this.wing.update(this.time, w.bank, w.pitch, THREE.MathUtils.clamp(w.bank, -1, 1));
    this.world.sock.rotation.x = 0.12 + Math.sin(this.time * 2.3) * 0.07;
    if (!this.menu) this.syncTargets(g);
    if (dt > 0) {
      if (l.hp < 45 && Math.random() < 0.5) this.smoke.add(l, [0, 2, 0], new THREE.Color(0.09, 0.09, 0.1), 2.4, 2.4);
      if (g.wingAlive && g.mode === 'dive' && w.pitch < -0.2) this.smoke.add(w, [rnd() * 3, 1, rnd() * 3], new THREE.Color(0.8, 0.8, 0.8), 1.6, 1.4);
    }
    for (const c of this.crates) {
      c.t = Math.min(1, c.t + dt / 5);
      const k = 1 - (1 - c.t) ** 1.25;
      c.o.position.set(c.from.x + (c.to.x - c.from.x) * k, c.from.y - 2 + (c.to.y - c.from.y + 2) * k, c.from.z + (c.to.z - c.from.z) * k);
      c.o.rotation.z = Math.sin(this.time * 2) * 0.16 * (1 - c.t);
      if (c.t >= 1) c.o.getObjectByName('chute')!.visible = false;
    }
    this.flash.intensity *= Math.exp(-dt * 6);
    this.fire.update(dt, wind);
    this.smoke.update(dt, wind);
    this.drawLinks(g, dt);
    this.moveCamera(g, dt);
    this.aimSun(l);
    this.world.update(this.camPos);

    const r = this.renderer;
    r.setViewport(0, 0, this.w, this.h);
    r.setScissorTest(false);
    if (this.composer) {
      this.grade!.uniforms.t.value = this.time;
      this.composer.render(dt);
    } else {
      r.setRenderTarget(null);
      r.clear();
      r.render(this.scene, this.camera);
    }
    if (this.pip && pipRect && g.wingAlive && !this.menu) {
      const s = Math.sin(w.hdg), c = Math.cos(w.hdg);
      // Burnun altındaki gerçek kamera konumu; ufkun biraz altına bakar.
      this.pipCam.position.set(w.x + s * 3.4, w.y - 0.5, w.z - c * 3.4);
      this.pipCam.up.set(0, 1, 0);
      this.pipCam.lookAt(w.x + s * 100, w.y - 34 + w.pitch * 60, w.z - c * 100);
      this.pipCam.rotateZ(-w.bank * 0.35);
      this.pipCam.aspect = pipRect.width / pipRect.height;
      this.pipCam.updateProjectionMatrix();
      const y = this.h - pipRect.bottom, k = pipRect.height / this.h;
      r.setRenderTarget(null);
      r.setViewport(pipRect.left, y, pipRect.width, pipRect.height);
      r.setScissor(pipRect.left, y, pipRect.width, pipRect.height);
      r.setScissorTest(true);
      r.shadowMap.autoUpdate = false;
      this.fire.setScale(this.pointScale * k);
      this.smoke.setScale(this.pointScale * k);
      const links = this.links.visible;
      this.links.visible = false;
      r.clear();
      r.render(this.scene, this.pipCam);
      r.shadowMap.autoUpdate = true;
      this.links.visible = links;
      this.fire.setScale(this.pointScale);
      this.smoke.setScale(this.pointScale);
      r.setScissorTest(false);
    }
  }

  /** Gölge kutusu lideri izler; titremesin diye gölge pikseline oturtulur. */
  private aimSun(l: Craft): void {
    const d = air.uSunD.value, texel = (SHADOW * 2) / this.sun.shadow.mapSize.x;
    const right = tmp.crossVectors(tmp2.set(0, 1, 0), d).normalize(), up = tmp2.crossVectors(d, right);
    const ahead = this.menu ? 0 : 150, cx = l.x + Math.sin(l.hdg) * ahead, cz = l.z - Math.cos(l.hdg) * ahead;
    const cy = this.map ? Math.max(0, this.map.height(cx, cz)) : 0;
    const a = right.x * cx + right.y * cy + right.z * cz, b = up.x * cx + up.y * cy + up.z * cz;
    const da = Math.round(a / texel) * texel - a, db = Math.round(b / texel) * texel - b;
    this.sun.target.position.set(cx + right.x * da + up.x * db, cy + right.y * da + up.y * db, cz + right.z * da + up.z * db);
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 1200);
  }

  /** Kare hızı düşükse önce çözünürlüğü, sonra efektleri azaltır. */
  private adapt(dt: number): void {
    this.slow = dt > 1 / 27 ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
    if (this.slow < 2.5) return;
    this.slow = 0;
    if (this.ratio > 1) this.ratio = Math.max(1, this.ratio * 0.8);
    else if (this.composer) { this.composer.dispose(); this.composer = null; }
    else if (this.world.thin()) return;
    else if (this.pip && !this.lite) this.pip = false;
    else if (this.ratio > 0.7) this.ratio *= 0.85;
    else return;
    this.resize();
  }

  private drawLinks(g: Game, dt: number): void {
    const pos = this.links.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.links.geometry.attributes.color as THREE.BufferAttribute;
    const node = (n: Node3): Vec => (n === 'us' ? { x: g.base.x, y: g.base.y + 10, z: g.base.z } : n === 'lider' ? g.leader : g.wing);
    this.links.visible = !this.menu && this.mode !== 'burun';
    if (this.menu) { this.pulses = []; return; }
    const put = (k: number, a: Vec, b: Vec, q: number, color: THREE.Color) => {
      const len = Math.hypot(a.x - b.x, a.z - b.z), lift = len * 0.05;
      // Yakın kolda boncuklar üst üste binince parlamasın.
      const dense = Math.min(1, 0.04 + len / 520);
      for (let i = 0; i < LINK_N; i++) {
        const t = (i + (this.time * 1.4) % 1) / LINK_N;
        const j = k * LINK_N + i;
        pos.setXYZ(j, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * lift, a.z + (b.z - a.z) * t);
        const flick = q < 0.35 && Math.random() > q * 2.6 ? 0 : (0.2 + q * 0.5) * dense;
        // Kameranın dibinden geçen boncuk ekranı kaplamasın.
        const near = THREE.MathUtils.smoothstep(tmp.set(pos.getX(j), pos.getY(j), pos.getZ(j)).distanceTo(this.camPos), 30, 90);
        const edge = t < 0.04 || t > 0.96 ? 0 : flick * near;
        col.setXYZ(j, color.r * edge, color.g * edge, color.b * edge);
      }
    };
    put(0, node('us'), g.leader, g.linkBase, LINK_BASE);
    put(1, g.leader, g.wing, g.wingAlive ? g.linkWing : 0, LINK_WING);
    pos.needsUpdate = col.needsUpdate = true;
    for (const p of this.pulses) {
      p.t += dt / p.dur;
      const a = node(p.from), b = node(p.to), t = Math.min(1, p.t);
      const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      if (tmp.set(at.x, at.y, at.z).distanceTo(this.camPos) > 32) this.fire.add(at, [0, 0, 0], p.from === 'us' || p.to === 'us' ? LINK_BASE : LINK_WING, 1.1, 0.16);
    }
    this.pulses = this.pulses.filter((p) => p.t < 1);
  }

  private moveCamera(g: Game, dt: number): void {
    const l = g.leader;
    const s = Math.sin(l.hdg), c = Math.cos(l.hdg);
    let roll = 0, fov = this.baseFov;
    if (this.menu) {
      const a = this.time * 0.1 + 2.4;
      this.camPos.set(l.x + Math.cos(a) * 27, l.y + 5 + Math.sin(a * 0.7) * 3, l.z + Math.sin(a) * 27);
      this.camLook.set(l.x * 0.8 + g.wing.x * 0.2, l.y + (this.w < this.h ? -7 : -3.5), l.z * 0.8 + g.wing.z * 0.2);
      // Geniş ekranda başlık solda durur, uçaklar sağa kayar.
      if (this.w > this.h) this.camLook.add(tmp.subVectors(this.camLook, this.camPos).cross(tmp2.set(0, 1, 0)).setLength(-8.5));
    } else if (this.mode === 'burun') {
      this.leader.root.updateMatrixWorld();
      this.camPos.copy(this.leader.eye).applyMatrix4(this.leader.root.matrixWorld);
      this.camLook.set(l.x + s * 200 * Math.cos(l.pitch), l.y + Math.sin(l.pitch) * 200 - 16, l.z - c * 200 * Math.cos(l.pitch));
      roll = l.bank;
      fov = 68;
    } else {
      const portrait = this.w < this.h ? 1.25 : 1;
      if (this.mode === 'takip') {
        const back = (24 + (l.speed - 58) * 0.09) * portrait;
        tmp.set(l.x - s * back, l.y + 6.6 - l.pitch * 9, l.z + c * back);
        tmp2.set(l.x + s * 70, l.y + 3 + l.pitch * 46, l.z - c * 70);
        roll = l.bank * 0.3;
        fov += Math.max(0, l.speed - 62) * 0.28;
      } else if (this.mode === 'kanat') {
        const w = g.wingAlive ? g.wing : l;
        tmp.set(w.x - Math.sin(w.hdg) * 19, w.y + 6, w.z + Math.cos(w.hdg) * 19);
        tmp2.set(w.x + Math.sin(w.hdg) * 40, w.y, w.z - Math.cos(w.hdg) * 40);
      } else {
        tmp.set(l.x - s * 150, l.y + 290, l.z + c * 150);
        tmp2.set(l.x + s * 90, l.y - 40, l.z - c * 90);
      }
      tmp.y = Math.max(tmp.y, g.ground(tmp.x, tmp.z) + 5);
      const far = this.camPos.distanceTo(tmp) > 600 ? 1 : 1 - Math.exp(-dt * 7);
      // Kamera uçakla birlikte taşınır, yalnız sapmayı yay gibi kapatır.
      if (far < 1 && this.mode !== 'kanat') { this.camPos.x += s * l.speed * dt * 0.86; this.camPos.z -= c * l.speed * dt * 0.86; }
      this.camPos.lerp(tmp, far);
      this.camLook.lerp(tmp2, far === 1 ? 1 : 1 - Math.exp(-dt * 9));
    }
    this.camera.position.copy(this.camPos);
    this.shake = Math.max(0, this.shake - dt * 1.1);
    const buzz = this.menu ? 0 : (g.map.gust * 0.05 + Math.max(0, l.speed - 75) * 0.0022) * (dt > 0 ? 1 : 0);
    const amp = this.shake * 3.2, t = this.time;
    this.camera.position.x += Math.sin(t * 31) * buzz + rnd() * amp;
    this.camera.position.y += Math.sin(t * 27 + 1) * buzz + rnd() * amp;
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camLook);
    this.camRoll += (roll - this.camRoll) * (this.mode === 'burun' ? 1 : 1 - Math.exp(-dt * 5));
    this.camera.rotateZ(-this.camRoll);
    const f = this.camera.fov + (fov - this.camera.fov) * Math.min(1, dt * 4);
    if (Math.abs(f - this.camera.fov) > 0.02) this.setFov(f);
    this.camera.updateMatrixWorld();
  }

  /** Dünya noktasını ekrana çevirir; arkada kalan noktalar kenara taşınsın diye işaretlenir. */
  project(p: Vec, lift = 0): { x: number; y: number; behind: boolean } {
    tmp.set(p.x, p.y + lift, p.z).project(this.camera);
    const behind = tmp.z > 1;
    return { x: (tmp.x * (behind ? -1 : 1) * 0.5 + 0.5) * this.w, y: (-tmp.y * (behind ? -1 : 1) * 0.5 + 0.5) * this.h, behind };
  }
}

const SHADOW = 340;
