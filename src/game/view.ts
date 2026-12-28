/** Oyunun Three.js sahnesi. Durumu Game'den okur, asla değiştirmez. */
import * as THREE from 'three';
import { AircraftMaterials, buildAircraft, type AircraftModel } from '../scene/aircraftModels';
import { type MapDef } from './maps';
import { JAM_R, RADAR_R, type Craft, type Game, type GameEvent, type Target, type Vec } from './sim';

export type CameraMode = 'takip' | 'kanat' | 'kus';
type Node3 = 'us' | 'lider' | 'kanat';

const SIZE = 3600;
const C_LEAD = '#22c7b8';
const C_WING = '#ff7a1f';
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

const glowTexture = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.7)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

/** Tek çizim çağrılı parçacık havuzu: patlama, duman, bağ sinyali. */
class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private base: Float32Array;
  private head = 0;
  constructor(private n: number, tex: THREE.Texture, additive: boolean, readonly gravity: number) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.siz = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.base = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { t: { value: tex }, k: { value: 500 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float k; varying vec4 c;
        void main(){ c=aCol; vec4 m=modelViewMatrix*vec4(position,1.); c.a*=smoothstep(8.,40.,-m.z); gl_PointSize=min(aSize*k/-m.z,220.); gl_Position=projectionMatrix*m; }`,
      fragmentShader: `uniform sampler2D t; varying vec4 c; void main(){ gl_FragColor=vec4(c.rgb,c.a*texture2D(t,gl_PointCoord).a); }`,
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
  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.siz[i] = 0; continue; }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      this.vel[i * 3 + 1] -= this.gravity * dt;
      for (let k = 0; k < 3; k++) { this.vel[i * 3 + k] *= 1 - dt * 1.2; this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; }
      this.siz[i] = this.base[i] * (1.6 - t * 0.6);
      this.col[i * 4 + 3] = t * 0.85;
    }
    for (const a of Object.values(this.points.geometry.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface TargetView { root: THREE.Group; kind: Target['kind']; dome?: THREE.Mesh; spin?: THREE.Object3D; beam: THREE.Mesh; wreck: boolean }

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(62, 1, 1, 6000);
  mode: CameraMode = 'takip';
  pip = true;
  menu = true;
  private scene = new THREE.Scene();
  private pipCam = new THREE.PerspectiveCamera(58, 1.6, 1, 4000);
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private world = new THREE.Group();
  private props = new THREE.Group();
  private mats = new AircraftMaterials();
  private leader: AircraftModel;
  private wing: AircraftModel;
  private drones: THREE.Group[] = [];
  private targetViews = new Map<number, TargetView>();
  private glow = glowTexture();
  private fire: Particles;
  private smoke: Particles;
  private links: THREE.Points;
  private pulses: { from: Node3; to: Node3; t: number; dur: number }[] = [];
  private crates: { o: THREE.Group; to: Vec; t: number; from: Vec }[] = [];
  private cells: THREE.InstancedMesh | null = null;
  private zone: THREE.Mesh;
  private pointer: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private waterMat: THREE.ShaderMaterial;
  private snow: THREE.Points;
  private clouds = new THREE.Group();
  private map: MapDef | null = null;
  private shake = 0;
  private time = 0;
  private camPos = new THREE.Vector3(0, 200, 300);
  private camLook = new THREE.Vector3();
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
    this.renderer.autoClear = false;
    this.ratio = Math.min(devicePixelRatio, this.lite ? 1.5 : 2);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(this.lite ? 1024 : 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -330; sc.right = sc.top = 330; sc.far = 1600;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 1.5;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.world, this.props, this.clouds);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() }, stars: { value: 0 }, aur: { value: 0 }, t: { value: 0 } },
      vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=(projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.)).xyww; }`,
      fragmentShader: `varying vec3 d; uniform vec3 top,low,sunC,sunD; uniform float stars,aur,t;
        float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
        void main(){ vec3 n=normalize(d); float y=max(n.y,0.);
          vec3 c=mix(low,top,1.-exp(-y*6.5));
          float s=max(dot(n,normalize(sunD)),0.);
          c+=sunC*(pow(s,900.)*3.+pow(s,40.)*.32+pow(s,6.)*.14);
          vec3 q=floor(n*170.); c+=stars*step(.9965,h(q))*smoothstep(.12,.5,y)*(.55+.45*sin(t*2.+h(q+3.)*40.));
          float b=sin(n.x*5.+sin(n.z*4.+t*.15)*1.6+t*.1);
          c+=aur*vec3(.12,.85,.55)*pow(max(b,0.),5.)*smoothstep(.1,.32,y)*smoothstep(.85,.3,y)*.8;
          c+=aur*vec3(.5,.2,.8)*pow(max(b,0.),9.)*smoothstep(.3,.6,y)*.35;
          gl_FragColor=vec4(c,1.); 
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -5;
    this.scene.add(sky);

    this.waterMat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), t: { value: 0 }, base: { value: new THREE.Color() }, sky: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3() } },
      fog: true,
      vertexShader: `varying vec3 w; 
        #include <fog_pars_vertex>
        void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; vec4 mvPosition=viewMatrix*p; gl_Position=projectionMatrix*mvPosition; 
        #include <fog_vertex>
        }`,
      fragmentShader: `varying vec3 w; uniform float t; uniform vec3 base,sky,sunC,sunD;
        #include <common>
        #include <fog_pars_fragment>
        float wv(vec2 p){ return sin(p.x*.11+t*.9+sin(p.y*.07))*.5+sin(p.y*.17-t*1.1+sin(p.x*.05)*2.)*.35+sin((p.x+p.y)*.31+t*1.7)*.15; }
        void main(){ vec3 v=normalize(cameraPosition-w); float far=1./(1.+length(cameraPosition-w)*.0016);
          float e=2.; float a=wv(w.xz); vec3 n=normalize(vec3((a-wv(w.xz+vec2(e,0.)))*.16*far,1.,(a-wv(w.xz+vec2(0.,e)))*.16*far));
          float f=pow(1.-max(dot(n,v),0.),3.5);
          vec3 c=mix(base*(.85+a*.14),sky,f*.75);
          c+=sunC*pow(max(dot(reflect(-v,n),normalize(sunD)),0.),160.)*1.6;
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.scene.fog = new THREE.FogExp2('#fff', 0.0008);

    this.mats.hull.color.set('#eef1ee');
    this.mats.hull.metalness = 0.1;
    this.mats.accent.patrol.color.set(C_LEAD);
    this.mats.accent.patrol.emissive.set(C_LEAD);
    this.mats.accent.recon.color.set(C_WING);
    this.mats.accent.recon.emissive.set(C_WING);
    this.leader = buildAircraft('male', 'patrol', this.mats);
    this.wing = buildAircraft('delta', 'recon', this.mats);
    for (const a of [this.leader, this.wing]) {
      a.root.scale.setScalar(0.95);
      a.root.traverse((o) => { if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.castShadow = true; });
      this.scene.add(a.root);
    }

    this.fire = new Particles(500, this.glow, true, 4);
    this.smoke = new Particles(500, this.glow, false, -3);
    this.scene.add(this.smoke.points, this.fire.points);

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINK_N * 2 * 3), 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(LINK_N * 2 * 3), 3));
    this.links = new THREE.Points(lg, new THREE.PointsMaterial({ size: LINK_SIZE, map: this.glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.links.frustumCulled = false;
    this.scene.add(this.links);

    this.zone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 64, 1, true).translate(0, 0.5, 0), this.wallMaterial('#ffd23f'));
    this.pointer = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 260, 16, 1, true).translate(0, 130, 0), this.wallMaterial('#ffffff'));
    this.zone.visible = this.pointer.visible = false;
    this.scene.add(this.zone, this.pointer);

    const sn = 1400, sp = new Float32Array(sn * 3);
    for (let i = 0; i < sn * 3; i++) sp[i] = Math.random() * 300;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, map: { value: this.glow } },
      vertexShader: `uniform float t; varying float a; void main(){ vec3 p=position+vec3(t*22.,-t*26.,t*9.)-cameraPosition; p=mod(p,300.)-150.; float l=length(p); a=smoothstep(150.,60.,l)*smoothstep(4.,18.,l);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+cameraPosition,1.); gl_PointSize=clamp(260./l,1.5,9.); }`,
      fragmentShader: `uniform sampler2D map; varying float a; void main(){ gl_FragColor=vec4(1.,1.,1.,a*.8*texture2D(map,gl_PointCoord).a); }`,
    }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
    this.resize();
  }

  private wallMaterial(color: string): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(color) }, o: { value: 0.55 } },
      vertexShader: `varying float y; void main(){ y=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float y; uniform vec3 c; uniform float o; void main(){ gl_FragColor=vec4(c,pow(1.-y,2.2)*o); }`,
    });
  }

  resize(): void {
    this.w = innerWidth; this.h = innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.fov = this.w < this.h ? 74 : 60;
    this.camera.updateProjectionMatrix();
    const k = (this.h * this.ratio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.pointScale = k;
    this.fire.setScale(k);
    this.smoke.setScale(k);
  }

  // ---------- Dünya kurulumu ----------

  load(map: MapDef): void {
    if (this.map === map) return this.resetActors();
    this.map = map;
    for (const g of [this.world, this.clouds]) this.clear(g);
    const L = map.look;
    const dir = new THREE.Vector3(...L.sunDir).normalize();
    this.sun.color.set(L.sun);
    this.sun.intensity = L.sunPower;
    this.hemi.color.set(L.hemi);
    this.hemi.groundColor.set(L.hemiGround);
    this.hemi.intensity = L.hemiPower;
    (this.scene.fog as THREE.FogExp2).color.set(L.skyLow);
    (this.scene.fog as THREE.FogExp2).density = L.fog;
    const su = this.skyMat.uniforms, wu = this.waterMat.uniforms;
    su.top.value.set(L.skyTop); su.low.value.set(L.skyLow); su.sunC.value.set(L.sun); su.sunD.value.copy(dir);
    su.stars.value = L.stars; su.aur.value = L.snow ? 1 : 0;
    wu.base.value.set(L.water); wu.sky.value.set(L.skyLow); wu.sunC.value.set(L.sun); wu.sunD.value.copy(dir);
    this.snow.visible = L.snow;
    this.buildTerrain(map);
    this.buildTrees(map);
    this.buildTowns(map);
    this.buildBase(map);
    this.buildClouds(L.snow ? 10 : 26, L.snow ? '#5d7396' : '#ffffff');
    this.resetActors();
  }

  private clear(g: THREE.Object3D): void {
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    g.clear();
  }

  private resetActors(): void {
    this.clear(this.props);
    this.targetViews.clear();
    this.crates = [];
    this.pulses = [];
    this.drones = [];
    this.cells = null;
    this.cellObj = -1;
    this.camPos.set(0, 400, 900);
  }

  private buildTerrain(map: MapDef): void {
    const seg = this.lite ? 150 : 210;
    let geo: THREE.BufferGeometry = new THREE.PlaneGeometry(SIZE, SIZE, seg, seg).rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, map.height(p.getX(i), p.getZ(i)));
    // Düz gölgeli üçgenler: her yüz tek renk alır.
    geo = geo.toNonIndexed();
    geo.computeVertexNormals();
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    const [low, mid, high, rock] = map.look.ground.map((c) => new THREE.Color(c));
    const snowCap = new THREE.Color('#f3f6fa');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 3) {
      const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const slope = nor.getY(i);
      const n = Math.sin(pos.getX(i) * 12.9 + pos.getZ(i) * 78.2) * 0.5 + 0.5;
      if (map.id === 'kanyon') c.copy(low).lerp(mid, 0.5 + 0.5 * Math.sin(y * 0.23)).lerp(high, slope < 0.75 ? 0.65 : 0);
      else {
        c.copy(low).lerp(mid, THREE.MathUtils.smoothstep(y, 3, 11)).lerp(high, THREE.MathUtils.smoothstep(y + n * 14, 30, 95));
        if (slope < 0.78) c.lerp(rock, THREE.MathUtils.smoothstep(0.78 - slope, 0, 0.16));
        if (map.id === 'vadi') c.lerp(snowCap, THREE.MathUtils.smoothstep(y + n * 12, 178, 200));
      }
      c.offsetHSL(0, 0, (n - 0.5) * 0.045);
      for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    ground.receiveShadow = true;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), this.waterMat);
    water.position.y = 0;
    this.world.add(ground, water);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: { m: THREE.Matrix4; c?: THREE.Color }[], shadow = true): void {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); if (it.c) mesh.setColorAt(i, it.c); });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.world.add(mesh);
  }

  private buildTrees(map: MapDef): void {
    const n = Math.round(map.look.trees * (this.lite ? 0.55 : 1));
    const items: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const base = new THREE.Color(map.look.tree);
    const desert = map.id === 'kanyon';
    for (let i = 0, tries = 0; i < n && tries < n * 8; tries++) {
      const x = (Math.random() - 0.5) * 2600, z = (Math.random() - 0.5) * 2600;
      const y = map.height(x, z);
      if (y < 5 || y > (desert ? 60 : 150) || map.flats.some((f) => Math.hypot(x - f.x, z - f.z) < f.r * 0.9)) continue;
      if (Math.abs(map.height(x + 6, z) - y) > 6) continue;
      const s = (desert ? 0.5 : 0.8) + Math.random() * 0.8;
      items.push({ m: new THREE.Matrix4().makeScale(s, s * (0.9 + Math.random() * 0.5), s).setPosition(x, y - 1, z), c: base.clone().offsetHSL((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.09) });
      i++;
    }
    const geo = desert ? new THREE.IcosahedronGeometry(5, 0).translate(0, 3, 0) : new THREE.ConeGeometry(6, 20, 6).translate(0, 10, 0);
    this.instanced(geo, new THREE.MeshLambertMaterial({ flatShading: true }), items);
  }

  private buildTowns(map: MapDef): void {
    const walls: { m: THREE.Matrix4; c: THREE.Color }[] = [], roofs: typeof walls = [];
    const o = new THREE.Object3D();
    const wallC = new THREE.Color(map.id === 'kanyon' ? '#e8c896' : '#f1ece0');
    for (const f of map.flats.filter((t) => t.town)) {
      for (let x = -f.r * 0.8; x < f.r * 0.8; x += 27) for (let z = -f.r * 0.8; z < f.r * 0.8; z += 27) {
        if (Math.hypot(x, z) > f.r * 0.82 || Math.random() < 0.3) continue;
        const px = f.x + x + (Math.random() - 0.5) * 7, pz = f.z + z + (Math.random() - 0.5) * 7;
        const y = map.height(px, pz);
        if (y < 6) continue;
        const near = 1 - Math.hypot(x, z) / f.r;
        const w = 9 + Math.random() * 6, d = 9 + Math.random() * 6, h = 7 + Math.random() * (6 + near * 22);
        const broken = map.id === 'vadi' && Math.random() < 0.22;
        const tilt = broken ? (Math.random() - 0.5) * 0.5 : 0;
        o.position.set(px, y - 1.5, pz);
        o.rotation.set(tilt, Math.random() < 0.8 ? 0 : 0.5, tilt * 0.7);
        o.scale.set(w, h, d);
        o.updateMatrix();
        walls.push({ m: o.matrix.clone(), c: wallC.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.1) });
        o.translateY(h);
        o.scale.set(w * 1.12, map.id === 'kanyon' || h > 18 ? 1.6 : 6, d * 1.12);
        o.updateMatrix();
        roofs.push({ m: o.matrix.clone(), c: new THREE.Color(map.look.roof[Math.floor(Math.random() * map.look.roof.length)]) });
      }
    }
    if (!walls.length) return;
    for (const o2 of map.objectives) if (o2.type === 'guard' && map.id === 'kanyon') {
      // Korunan yardım konvoyu.
      for (let i = 0; i < 5; i++) {
        const x = o2.x - 90 + i * 24, z = o2.z + 128 + Math.sin(i) * 5, y = map.height(x, z);
        for (const [w, h, dx, color] of [[13, 7, 0, '#f4efe4'], [5, 5.5, 9.5, '#22a79b']] as const) {
          const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, 7), new THREE.MeshLambertMaterial({ color }));
          t.position.set(x + dx, y + h / 2 + 1.4, z);
          t.castShadow = true;
          this.world.add(t);
        }
      }
    }
    const night = map.look.snow;
    this.instanced(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ emissive: night ? '#7a4a18' : '#000000' }), walls);
    this.instanced(new THREE.CylinderGeometry(0.36, 0.71, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ flatShading: true }), roofs);
  }

  private buildBase(map: MapDef): void {
    const [x, z] = map.base;
    const y = map.height(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -Math.atan2(-x, z);
    const box = (w: number, h: number, d: number, px: number, py: number, pz: number, color: string, emissive = '#000') => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color, emissive }));
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    box(26, 1.6, 190, 0, 0.6, 0, '#3c434a');
    for (let i = -5; i <= 5; i++) box(1.6, 0.4, 9, 0, 1.6, i * 16, '#f5f1e2', '#444');
    for (const s of [-1, 1]) for (let i = -6; i <= 6; i++) box(0.9, 0.9, 0.9, s * 13, 1.8, i * 14, '#ffd98a', '#ffb84a');
    for (const k of [0, 1]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 28, 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshLambertMaterial({ color: k ? C_WING : C_LEAD, side: THREE.DoubleSide }));
      h.position.set(44, 0, -30 + k * 36);
      h.castShadow = true;
      g.add(h);
    }
    box(9, 34, 9, -38, 17, 10, '#f1ece0');
    box(15, 7, 15, -38, 37, 10, '#2b6f86', '#0d3340');
    box(17, 1.4, 17, -38, 41, 10, '#d8503a');
    const dish = new THREE.Mesh(new THREE.SphereGeometry(9, 18, 8, 0, Math.PI * 2, 0, 1), new THREE.MeshLambertMaterial({ color: '#f5f1e2', side: THREE.DoubleSide }));
    dish.position.set(-38, 54, 10);
    dish.rotation.x = 2.2;
    g.add(dish);
    this.world.add(g);
  }

  private buildClouds(n: number, color: string): void {
    const mat = new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.42, transparent: true, opacity: 0.93 });
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, mat, n * 5);
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 3400, z = (Math.random() - 0.5) * 3400, y = 440 + Math.random() * 180;
      for (let k = 0; k < 5; k++) {
        const s = 26 + Math.random() * 34;
        o.position.set(x + (k - 2) * 38, y + Math.random() * 12, z + (Math.random() - 0.5) * 50);
        o.scale.set(s * 1.3, s * 0.55, s);
        o.updateMatrix();
        mesh.setMatrixAt(i * 5 + k, o.matrix);
      }
    }
    mesh.frustumCulled = false;
    this.clouds.add(mesh);
  }

  // ---------- Hedefler ----------

  private makeTarget(t: Target): TargetView {
    const root = new THREE.Group();
    root.position.set(t.x, this.map!.height(t.x, t.z) < 0 ? 0 : t.y - (t.kind === 'jammer' || t.kind === 'radar' ? 14 : 2), t.z);
    const L = (color: string, emissive = '#000') => new THREE.MeshLambertMaterial({ color, emissive, flatShading: true });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = root) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      p.add(o);
      return o;
    };
    let dome: THREE.Mesh | undefined, spin: THREE.Object3D | undefined;
    const beamColor = t.kind === 'survivor' ? '#ffd23f' : t.kind === 'aid' ? '#6fe0ff' : '#ff3b30';
    if (t.kind === 'survivor') {
      if (this.map!.height(t.x, t.z) < 1) {
        add(new THREE.BoxGeometry(7, 3, 15), L('#f4efe4'), 0, 1, 0);
        add(new THREE.BoxGeometry(5, 3, 5), L('#d8503a'), 0, 3.6, 2);
      } else {
        add(new THREE.ConeGeometry(6, 7, 4), L('#ff8a1f', '#5a2600'), 0, 3, 0);
        add(new THREE.CylinderGeometry(0.9, 0.9, 5, 6), L('#ffe14a', '#554400'), 8, 2.5, 3);
        add(new THREE.SphereGeometry(1.2, 8, 6), L('#f0c39a'), 8, 5.8, 3);
      }
    } else if (t.kind === 'aid') {
      add(new THREE.CylinderGeometry(15, 15, 1, 28), L('#f5f1e2'), 0, 0.6, 0);
      add(new THREE.BoxGeometry(18, 1, 5), L('#d8503a', '#401008'), 0, 1.2, 0);
      add(new THREE.BoxGeometry(5, 1, 18), L('#d8503a', '#401008'), 0, 1.2, 0);
    } else {
      add(new THREE.CylinderGeometry(9, 12, 6, 8), L('#4a5058'), 0, 3, 0);
      add(new THREE.CylinderGeometry(1.6, 3, 26, 6), L('#6b737c'), 0, 18, 0);
      spin = new THREE.Group();
      spin.position.y = 31;
      root.add(spin);
      if (t.kind === 'radar') add(new THREE.BoxGeometry(20, 8, 1.6), L('#d8503a', '#5a1008'), 0, 0, 0, spin);
      else for (let i = 0; i < 4; i++) { const a = add(new THREE.ConeGeometry(3, 9, 8).rotateX(Math.PI / 2).translate(0, 0, 6), L('#c03bd0', '#4a0a55'), 0, 0, 0, spin); a.rotation.y = (i * Math.PI) / 2; }
      const r = t.kind === 'radar' ? RADAR_R : JAM_R * 0.55;
      const mat = this.wallMaterial(t.kind === 'radar' ? '#ff2d20' : '#c04be0');
      mat.uniforms.o.value = t.kind === 'radar' ? 0.42 : 0.16;
      dome = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 260, 64, 1, true).translate(0, 90, 0), mat);
      root.add(dome);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 200, 10, 1, true).translate(0, 100, 0), this.wallMaterial(beamColor));
    root.add(beam);
    this.props.add(root);
    return { root, kind: t.kind, dome, spin, beam, wreck: false };
  }

  private syncTargets(g: Game): void {
    for (const t of g.targets) {
      let v = this.targetViews.get(t.id);
      if (!v) this.targetViews.set(t.id, (v = this.makeTarget(t)));
      const known = t.kind !== 'survivor' || t.found;
      v.beam.visible = known && !t.done && (t.marked || t.found);
      if (v.spin && !t.done) v.spin.rotation.y = this.time * 1.4;
      if (t.done && v.dome && !v.wreck) {
        v.wreck = true;
        v.dome.visible = false;
        v.spin!.visible = false;
        v.root.children[1].rotation.z = 0.9;
        v.root.children[1].position.set(-8, 9, 0);
      }
      if (v.wreck && Math.random() < 0.12) this.smoke.add({ x: t.x, y: t.y - 6, z: t.z }, [2, 9, 0], new THREE.Color('#2c2c30'), 12, 3);
    }
    while (this.drones.length < g.drones.length) {
      const d = new THREE.Group();
      const dark = new THREE.MeshLambertMaterial({ color: '#23262c' }), red = new THREE.MeshLambertMaterial({ color: '#ff3b30', emissive: '#a01008' });
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(4).scale(1, 0.55, 1.3), dark);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), red);
      eye.position.z = -4;
      d.add(body, eye);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const r = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.4, 5, 14).rotateX(Math.PI / 2), i % 2 ? dark : red);
        r.position.set(Math.cos(a) * 6, 0.8, Math.sin(a) * 6);
        d.add(r);
      }
      this.props.add(d);
      this.drones.push(d);
    }
    this.drones.forEach((o, i) => {
      const d = g.drones[i];
      o.visible = !!d;
      if (d) { this.place(o, d); if (d.jam > 0) o.rotation.z += Math.sin(this.time * 50) * 0.5; }
    });

    const o = g.objective;
    const zoned = !!o && (o.type === 'scan' || o.type === 'sar') && g.nextObj <= 0;
    this.zone.visible = zoned;
    if (zoned && 'r' in o!) { this.zone.position.set(o.x, Math.max(-5, this.map!.height(o.x, o.z) - 25), o.z); this.zone.scale.set(o.r, 130, o.r); }
    if (this.cells && (!g.cells.length || this.cellObj !== g.objIndex)) { this.props.remove(this.cells); this.cells.dispose(); this.cells = null; }
    if (g.cells.length) {
      if (!this.cells) {
        this.cellObj = g.objIndex;
        this.cells = new THREE.InstancedMesh(new THREE.PlaneGeometry(35, 35).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.34, depthWrite: false, depthTest: false, fog: false }), g.cells.length);
        this.cells.frustumCulled = false;
        const m = new THREE.Matrix4();
        g.cells.forEach((c, i) => this.cells!.setMatrixAt(i, m.makeTranslation(c.x, g.ground(c.x, c.z) + 4, c.z)));
        this.props.add(this.cells);
      }
      g.cells.forEach((c, i) => this.cells!.setColorAt(i, c.done ? CELL_ON : CELL_OFF));
      this.cells.instanceColor!.needsUpdate = true;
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
      const d = tmp.set(e.at.x, e.at.y, e.at.z).distanceTo(this.camera.position);
      this.shake = Math.max(this.shake, Math.min(1, 260 / d));
      for (let i = 0; i < 70; i++) {
        const v: [number, number, number] = [(Math.random() - 0.5) * 90, Math.random() * 75, (Math.random() - 0.5) * 90];
        this.fire.add(e.at, v, new THREE.Color().setHSL(0.03 + Math.random() * 0.09, 1, 0.55), 12 + Math.random() * 16, 0.5 + Math.random() * 0.9);
        if (i % 2) this.smoke.add(e.at, [v[0] * 0.5, v[1] * 0.6, v[2] * 0.5], new THREE.Color('#3a3634'), 26, 2 + Math.random() * 2);
      }
    }
    if (e.type === 'zap') for (let i = 0; i < 34; i++) this.fire.add(e.at, [(Math.random() - 0.5) * 80, (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 80], new THREE.Color('#6fe0ff'), 6, 0.7);
    if (e.type === 'found' || e.type === 'mark' || e.type === 'spawn') for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.fire.add(e.at, [Math.cos(a) * 46, 14, Math.sin(a) * 46], new THREE.Color(e.type === 'mark' ? '#ff5a40' : '#ffd23f'), 7, 1);
    }
    if (e.type === 'drop') {
      const t = g.target(e.target!)!;
      const o = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(5, 4, 5), new THREE.MeshLambertMaterial({ color: '#c9945a' }));
      const chute = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: C_WING, side: THREE.DoubleSide, flatShading: true }));
      chute.position.y = 13;
      chute.name = 'chute';
      box.castShadow = chute.castShadow = true;
      o.add(box, chute);
      this.props.add(o);
      this.crates.push({ o, from: e.at, to: { x: t.x + 6, y: t.y, z: t.z + 6 }, t: 0 });
    }
  }

  // ---------- Kare ----------

  render(g: Game, dt: number, pipRect: DOMRect | null): void {
    this.time += dt;
    this.adapt(dt);
    this.skyMat.uniforms.t.value = this.waterMat.uniforms.t.value = this.time;
    (this.snow.material as THREE.ShaderMaterial).uniforms.t.value = this.time;
    this.clouds.position.x = Math.sin(this.time * 0.01) * 200;

    this.place(this.leader.root, g.leader);
    this.place(this.wing.root, g.wing);
    this.wing.root.visible = g.wingAlive;
    for (const m of [this.leader, this.wing]) { m.spin(this.time * 38); m.setStrobe(this.time % 1.1 < 0.12); }
    if (!this.menu) this.syncTargets(g);
    if (g.leader.hp < 45 && Math.random() < 0.4) this.smoke.add(g.leader, [0, 4, 0], new THREE.Color('#3a3a40'), 7, 1.6);
    if (g.wingAlive && g.mode === 'dive' && g.wing.pitch < -0.2) for (let i = 0; i < 2; i++) this.fire.add(g.wing, [(Math.random() - 0.5) * 8, 6, (Math.random() - 0.5) * 8], new THREE.Color(C_WING), 7, 0.6);
    for (const c of this.crates) {
      c.t = Math.min(1, c.t + dt / 3.4);
      c.o.position.set(c.from.x + (c.to.x - c.from.x) * c.t, c.from.y + (c.to.y - c.from.y) * c.t, c.from.z + (c.to.z - c.from.z) * c.t);
      c.o.rotation.z = Math.sin(this.time * 2.4) * 0.22 * (1 - c.t);
      if (c.t >= 1) c.o.getObjectByName('chute')!.visible = false;
    }
    this.fire.update(dt);
    this.smoke.update(dt);
    this.drawLinks(g, dt);
    this.moveCamera(g, dt);
    this.sun.target.position.set(g.leader.x, 0, g.leader.z);
    this.sun.position.copy(this.skyMat.uniforms.sunD.value as THREE.Vector3).multiplyScalar(750).add(this.sun.target.position);

    const r = this.renderer;
    r.setViewport(0, 0, this.w, this.h);
    r.setScissorTest(false);
    r.clear();
    r.render(this.scene, this.camera);
    if (this.pip && pipRect && g.wingAlive && !this.menu) {
      const w = g.wing;
      this.pipCam.position.set(w.x - Math.sin(w.hdg) * 26, w.y + 11, w.z + Math.cos(w.hdg) * 26);
      this.pipCam.lookAt(w.x + Math.sin(w.hdg) * 60, w.y - 14 + w.pitch * 40, w.z - Math.cos(w.hdg) * 60);
      this.pipCam.aspect = pipRect.width / pipRect.height;
      this.pipCam.updateProjectionMatrix();
      const y = this.h - pipRect.bottom;
      r.setViewport(pipRect.left, y, pipRect.width, pipRect.height);
      r.setScissor(pipRect.left, y, pipRect.width, pipRect.height);
      r.setScissorTest(true);
      r.shadowMap.autoUpdate = false;
      const ps = this.pointScale * (pipRect.height / this.h);
      this.fire.setScale(ps);
      this.smoke.setScale(ps);
      (this.links.material as THREE.PointsMaterial).size = LINK_SIZE * (pipRect.height / this.h);
      r.clear();
      r.render(this.scene, this.pipCam);
      r.shadowMap.autoUpdate = true;
      this.fire.setScale(this.pointScale);
      this.smoke.setScale(this.pointScale);
      (this.links.material as THREE.PointsMaterial).size = LINK_SIZE;
    }
  }

  /** Kare hızı düşükse çözünürlüğü kademeli azaltır. */
  private adapt(dt: number): void {
    this.slow = dt > 1 / 32 ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
    if (this.slow > 2.5 && this.ratio > 0.8) { this.slow = 0; this.ratio *= 0.8; this.resize(); }
  }

  private drawLinks(g: Game, dt: number): void {
    const pos = this.links.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.links.geometry.attributes.color as THREE.BufferAttribute;
    const node = (n: Node3): Vec => (n === 'us' ? { x: g.base.x, y: g.base.y + 40, z: g.base.z } : n === 'lider' ? g.leader : g.wing);
    this.links.visible = !this.menu;
    if (this.menu) { this.pulses = []; return; }
    const put = (k: number, a: Vec, b: Vec, q: number, color: THREE.Color) => {
      const len = Math.hypot(a.x - b.x, a.z - b.z), lift = len * 0.06;
      // Yakın kolda boncuklar üst üste binince parlamasın.
      const dense = Math.min(1, 0.08 + len / 420);
      for (let i = 0; i < LINK_N; i++) {
        const t = (i + (this.time * 1.4) % 1) / LINK_N;
        const j = k * LINK_N + i;
        pos.setXYZ(j, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * lift, a.z + (b.z - a.z) * t);
        const flick = q < 0.35 && Math.random() > q * 2.6 ? 0 : (0.25 + q * 0.6) * dense;
        const edge = t < 0.04 || t > 0.96 ? 0 : flick;
        col.setXYZ(j, color.r * edge, color.g * edge, color.b * edge);
      }
    };
    put(0, node('us'), g.leader, g.linkBase, LINK_BASE);
    put(1, g.leader, g.wing, g.wingAlive ? g.linkWing : 0, LINK_WING);
    pos.needsUpdate = col.needsUpdate = true;
    for (const p of this.pulses) {
      p.t += dt / p.dur;
      const a = node(p.from), b = node(p.to), t = Math.min(1, p.t);
      this.fire.add({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, [0, 0, 0], p.from === 'us' || p.to === 'us' ? LINK_BASE : LINK_WING, 3.6, 0.16);
    }
    this.pulses = this.pulses.filter((p) => p.t < 1);
  }

  private moveCamera(g: Game, dt: number): void {
    const l = g.leader;
    const s = Math.sin(l.hdg), c = Math.cos(l.hdg);
    if (this.menu) {
      const a = this.time * 0.12;
      this.camPos.set(l.x + Math.cos(a) * 62, l.y + 12, l.z + Math.sin(a) * 62);
      this.camLook.set((l.x + g.wing.x) / 2, l.y + (this.w < this.h ? -14 : 2), (l.z + g.wing.z) / 2);
    } else {
      const portrait = this.w < this.h ? 1.3 : 1;
      if (this.mode === 'takip') {
        tmp.set(l.x - s * 44 * portrait, l.y + 17 - l.pitch * 16, l.z + c * 44 * portrait);
        tmp2.set(l.x + s * 60, l.y + 6 + l.pitch * 45, l.z - c * 60);
      } else if (this.mode === 'kanat') {
        const w = g.wingAlive ? g.wing : l;
        tmp.set(w.x - Math.sin(w.hdg) * 42, w.y + 18, w.z + Math.cos(w.hdg) * 42);
        tmp2.set(w.x + Math.sin(w.hdg) * 40, w.y, w.z - Math.cos(w.hdg) * 40);
      } else {
        tmp.set(l.x - s * 170, l.y + 330, l.z + c * 170);
        tmp2.set(l.x + s * 90, l.y - 40, l.z - c * 90);
      }
      tmp.y = Math.max(tmp.y, g.ground(tmp.x, tmp.z) + 9);
      const far = this.camPos.distanceTo(tmp) > 700 ? 1 : 1 - Math.exp(-dt * 5.5);
      this.camPos.lerp(tmp, far);
      this.camLook.lerp(tmp2, far === 1 ? 1 : 1 - Math.exp(-dt * 8));
    }
    this.camera.position.copy(this.camPos);
    this.shake = Math.max(0, this.shake - dt * 1.3);
    if (this.shake > 0) this.camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake * 7));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camLook);
    if (!this.menu && this.mode === 'takip') this.camera.rotateZ(-l.bank * 0.16);
    this.camera.updateMatrixWorld();
  }

  /** Dünya noktasını ekrana çevirir; arkada kalan noktalar kenara taşınsın diye işaretlenir. */
  project(p: Vec, lift = 0): { x: number; y: number; behind: boolean } {
    tmp.set(p.x, p.y + lift, p.z).project(this.camera);
    const behind = tmp.z > 1;
    return { x: (tmp.x * (behind ? -1 : 1) * 0.5 + 0.5) * this.w, y: (-tmp.y * (behind ? -1 : 1) * 0.5 + 0.5) * this.h, behind };
  }
}

const LINK_N = 26;
const LINK_SIZE = 4;
const LINK_BASE = new THREE.Color('#ffe9a8');
const LINK_WING = new THREE.Color('#ff9a4a');
const CELL_ON = new THREE.Color('#22c7b8');
const CELL_OFF = new THREE.Color('#ffd23f');
