/** Doğal dünya: arazi, su, gökyüzü, orman, yerleşim ve üs. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../sim/math';
import { AREA, makeLayout, MASK_N, type Layout } from './layout';
import type { MapDef } from './maps';
import { facadeTexture, leafTexture, needleTexture, noiseSet, roofTexture, runwayTexture } from './textures';

const EXTENT = 7000;

/** Güneşe bakarken ışıyan, yükseldikçe seyrelen sis. Bütün malzemeler aynı değerleri paylaşır. */
export const air = { uSunD: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uTime: { value: 0 }, uNoise: { value: null as THREE.Texture | null }, uNormal: { value: null as THREE.Texture | null } };

const C = THREE.ShaderChunk;
C.fog_pars_vertex = `#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vAir;\n#endif`;
C.fog_vertex = `#ifdef USE_FOG\n vFogDepth = -mvPosition.z; vAir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vAir; uniform vec3 uSunD, uSunC, uCool, uHaze;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear, fogFar;\n #endif\n#endif`;
// Sis ton eşlemeden önce karışır; ekrana doğrudan çizen telefonlarda da renk aynı kalır.
C.fog_fragment = '';
C.tonemapping_fragment = `#ifdef USE_FOG
  float airLen = length(vAir), airTop = max(cameraPosition.y + vAir.y * .5, 0.);
  float airOd = airLen * fogDensity * mix(.55, 1.25, exp(-airTop / 170.));
  float fogFactor = 1. - exp(-airOd * airOd * 1.1 - airOd * .32);
  float airDot = dot(vAir / max(airLen, 1.), uSunD), airSun = pow(max(airDot, 0.), 7.);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uCool, uHaze, smoothstep(-.7, .85, airDot)) + uSunC * airSun * .28, fogFactor);
#endif
${C.tonemapping_fragment}`;

/** Malzemeye hava ışığını ve isteğe bağlı gölgelendirici eklerini bağlar. */
export function airy<T extends THREE.Material>(m: T, key = '', patch?: (s: THREE.WebGLProgramParametersWithUniforms) => void): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, air);
    patch?.(s);
  };
  m.customProgramCacheKey = () => `air${key}`;
  return m;
}

export interface SkyRig { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }

export function createSky(): SkyRig {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...air, top: { value: new THREE.Color() }, cover: { value: 0.5 }, stars: { value: 0 }, aur: { value: 0 }, disc: { value: 1 } },
    vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=(projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.)).xyww; }`,
    fragmentShader: `varying vec3 d; uniform vec3 top,uHaze,uCool,uSunC,uSunD; uniform float stars,aur,uTime,cover,disc; uniform sampler2D uNoise;
      float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
      float dens(vec2 p){
        float n=textureLod(uNoise,p*.11,0.).r*.55+textureLod(uNoise,p*.31+.2,0.).g*.29+textureLod(uNoise,p*.9+.7,0.).g*.13+textureLod(uNoise,p*2.1,0.).b*.03;
        return smoothstep(1.02-cover,1.42-cover,n+.32);
      }
      void main(){
        vec3 n=normalize(d); float y=max(n.y,0.), s=max(dot(n,uSunD),0.);
        // Ufukta kalınlaşan hava, güneş çevresinde öne saçılma.
        float thick=exp(-y*5.2)*.82+exp(-y*22.)*.18;
        vec3 hz=mix(uCool,uHaze,smoothstep(-.7,.85,dot(n,uSunD)));
        vec3 c=mix(top*(1.-.22*y),hz,thick);
        c+=uSunC*(pow(s,7.)*.28*thick+pow(s,28.)*.12+pow(s,350.)*.7*disc);
        c+=uSunC*smoothstep(.99975,.99988,s)*22.*disc;
        vec3 q=floor(n*230.); float r=h(q);
        c+=stars*step(.9975,r)*smoothstep(.08,.5,y)*(.4+.6*h(q+5.))*(.7+.3*sin(uTime*3.+r*900.))*.8;
        float cur=textureLod(uNoise,vec2(atan(n.x,n.z)*.35+uTime*.0035,.3+y*.05),0.).r;
        float fold=pow(max(0.,1.-abs(cur-.5)*5.),2.), ray=.55+.45*textureLod(uNoise,vec2(atan(n.x,n.z)*4.+uTime*.01,.6),0.).g;
        c+=aur*fold*ray*smoothstep(.08,.26,y)*smoothstep(.85,.3,y)*mix(vec3(.05,.5,.27),vec3(.22,.08,.4),smoothstep(.2,.65,y))*.8;
        if(n.y>.015){
          vec2 p=n.xz/(n.y+.09)*1.15+vec2(uTime*.0035,uTime*.0018);
          float a=dens(p);
          if(a>.004){
            vec2 l=uSunD.xz/(uSunD.y+.35)*.16;
            float shade=dens(p+l)*.6+dens(p+l*2.2)*.4;
            float lit=exp(-shade*2.1)*(1.-a*.25);
            vec3 cl=mix(mix(top,hz,.55)*.56+hz*.12,hz*.38+uSunC*.62,lit);
            cl+=uSunC*pow(s,10.)*(1.-a)*.9;
            a*=smoothstep(.015,.13,n.y);
            c=mix(c,mix(cl,hz,exp(-y*9.)*.75),a*.94);
          }
        }
        // Yansıma haritası için ufuk altı toprak rengidir.
        c=mix(c,uHaze*vec3(.34,.32,.27),smoothstep(0.,-.12,n.y)*(1.-disc));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  return { mesh, mat };
}

const BIOME: Record<string, string> = {
  // Çayır, tarla, orman tabanı, kaya, kar başlığı
  yesil: `
    float dry=smoothstep(.38,.68,a.r*.6+b.g*.4);
    vec3 grass=mix(uC1,uC1*vec3(1.22,1.1,.88),dry); grass*=.72+.56*c.g; grass=mix(vec3(dot(grass,vec3(.33))),grass,.84); grass=mix(grass,uC2,smoothstep(.55,.8,b.r)*.45);
    vec3 forest=uC2*(.55+.5*c.b);
    col=mix(grass,forest,smoothstep(.12,.6,mk.g));
    if(mk.a>.05){
      float id=floor(mk.a*5.3); vec2 fr=mat2(.94,.342,-.342,.94)*wp.xz;
      float row=.5+.5*sin(fr.y*(id<2.?2.1:1.3)); row=mix(.5,row,smoothstep(700.,150.,dist));
      vec3 crop=id<1.5?vec3(.30,.215,.14):id<2.5?vec3(.56,.46,.24):id<3.5?vec3(.26,.33,.13):id<4.5?vec3(.42,.42,.19):vec3(.62,.54,.33);
      col=mix(col,crop*(.72+.24*row+.3*c.g),smoothstep(.05,.14,mk.a));
    }
    float wet=smoothstep(7.5,2.,wp.y+(b.g-.5)*5.);
    col=mix(col,uC0*(.62+.5*c.b),wet); rough=mix(.95,.7,wet);
    float rk=smoothstep(.77,.61,ny+(c.g-.5)*.2+(b.g-.5)*.16);
    col=mix(col,rock*uC3,rk);
    #ifdef SNOWCAP
    float sn=smoothstep(215.,265.,wp.y+(b.r-.5)*70.)*smoothstep(.6,.76,ny+(c.g-.5)*.1);
    col=mix(col,vec3(.82,.86,.9),sn); rough=mix(rough,.6,sn);
    #endif
  `,
  col: `
    float band=texture2D(uNoise,vec2((wp.x+wp.z)*.0016,wp.y*.019)).g*.76+texture2D(uNoise,vec2(.4,wp.y*.05)).b*.24;
    vec3 strata=mix(uC2,uC1,smoothstep(.3,.5,band)); strata=mix(strata,uC3,smoothstep(.62,.74,band)*.75);
    float up=smoothstep(.62,.9,ny+(c.g-.5)*.14);
    vec3 sand=mix(uC0,uC1,smoothstep(.35,.75,a.r*.5+b.g*.5)*.7)*(.74+.5*c.g);
    float ripple=.5+.5*sin(wp.x*.9+wp.z*.35+b.r*22.);
    sand*=.94+.12*mix(.5,ripple,smoothstep(420.,80.,dist));
    col=mix(strata*(.55+.8*rock.r),sand,up);
    col=mix(col,vec3(.24,.24,.12)*(.7+.6*c.b),smoothstep(.1,.35,mk.g)*.55*up);
  `,
  kar: `
    vec3 snow=mix(uC1,uC2,smoothstep(.35,.7,b.g))*(.9+.14*c.g);
    float drift=.5+.5*sin(wp.x*.16-wp.z*.11+b.r*16.); snow*=.96+.05*drift;
    col=mix(snow,vec3(.30,.34,.33)*(.6+.6*c.b),smoothstep(.15,.65,mk.g)*.55);
    float rk=smoothstep(.80,.62,ny+(c.g-.5)*.3+(b.r-.5)*.14);
    col=mix(col,rock*uC3,rk); rough=mix(.72,.95,rk);
    float ice=smoothstep(168.,140.,distance(wp.xz,vec2(40.,-260.))+(b.g-.5)*40.);
    float crack=smoothstep(.72,.95,texture2D(uNoise,wp.xz/210.).a)*.6+smoothstep(.8,.97,texture2D(uNoise,wp.xz/70.+.4).a)*.4;
    col=mix(col,mix(vec3(.24,.40,.50),vec3(.72,.82,.88),crack*.8+smoothstep(.5,.8,b.g)*.35),ice); rough=mix(rough,.16,ice);
  `,
};

export class World {
  readonly group = new THREE.Group();
  layout!: Layout;
  private tex = noiseSet();
  private own: { dispose(): void }[] = [];
  private cache = new Map<string, THREE.Texture>();
  readonly sock = new THREE.Group();
  private trees: THREE.InstancedMesh[] = [];
  private thinned = false;
  private crowns: THREE.BufferGeometry[] = [];

  constructor(private lite: boolean) {
    air.uNoise.value = this.tex.noise;
    air.uNormal.value = this.tex.normal;
  }

  /** Ağaç ayrıntısını kamera uzaklığına göre seçer. */
  update(cam: THREE.Vector3): void {
    if (this.crowns.length) for (const t of this.trees) if (this.crowns.includes(t.geometry)) t.geometry = this.crowns[!this.thinned && t.boundingSphere!.center.distanceTo(cam) < t.boundingSphere!.radius + 90 ? 1 : 0];
  }

  /** Zayıf cihazda ağaçların yarıdan fazlası kaldırılır. İkinci çağrı bir şey yapmaz. */
  thin(): boolean {
    const first = !this.thinned;
    this.thinned = true;
    for (const t of this.trees) t.count = Math.ceil(t.instanceMatrix.count * 0.45);
    return first;
  }

  private tx<T extends THREE.Texture>(k: string, make: () => T): T {
    let t = this.cache.get(k);
    if (!t) this.cache.set(k, (t = make()));
    return t as T;
  }

  private add(mesh: THREE.Mesh, cast = true, receive = true): THREE.Mesh {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    this.group.add(mesh);
    return mesh;
  }

  build(m: MapDef): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); if (o instanceof THREE.InstancedMesh) o.dispose(); } });
    this.group.clear();
    for (const d of this.own.splice(0)) d.dispose();
    this.crowns.forEach((c) => c.dispose());
    this.crowns = [];
    this.layout = makeLayout(m);
    this.terrain(m);
    this.water(m);
    this.vegetation(m);
    this.town(m);
    this.bridges();
    this.base(m);
    if (m.id === 'ada') this.boats(m);
  }

  // ---------- Arazi ----------

  private terrain(m: MapDef): void {
    const seg = this.lite ? 230 : 380, n = seg + 1;
    const pos = new Float32Array(n * n * 3), idx = new Uint32Array(seg * seg * 6);
    // Örgü ortada sık, ufka doğru seyrektir.
    const warp = (i: number) => { const u = (i / seg) * 2 - 1; return (0.36 * u + 0.64 * u * u * u) * (EXTENT / 2); };
    const ax = Array.from({ length: n }, (_, i) => warp(i));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.set([ax[i], m.height(ax[i], ax[j]), ax[j]], (j * n + i) * 3);
    let q = 0;
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.set((i + j) & 1 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], q);
      q += 6;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();

    const mask = new THREE.DataTexture(this.layout.mask, MASK_N, MASK_N);
    mask.magFilter = THREE.LinearFilter;
    mask.minFilter = THREE.LinearMipmapLinearFilter;
    mask.generateMipmaps = true;
    mask.anisotropy = 8;
    mask.needsUpdate = true;
    this.own.push(mask);
    const biome = m.id === 'kanyon' ? 'col' : m.id === 'kutup' ? 'kar' : 'yesil';
    const mat = airy(new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.55 }), `terrain${m.id}`, (s) => {
      const col = m.look.ground.map((h) => new THREE.Color(h));
      Object.assign(s.uniforms, { uMask: { value: mask }, uC0: { value: col[0] }, uC1: { value: col[1] }, uC2: { value: col[2] }, uC3: { value: col[3] } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 wp; varying vec3 wn;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position; wn=normal;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          ${m.id === 'vadi' ? '#define SNOWCAP' : ''}
          varying vec3 wp; varying vec3 wn; uniform sampler2D uMask,uNoise,uNormal; uniform vec3 uC0,uC1,uC2,uC3; uniform float uTime;
          float gRough; vec3 gWn; float gRk;`)
        .replace('#include <color_fragment>', `
          float dist=length(cameraPosition-wp); gWn=normalize(wn); float ny=gWn.y;
          vec4 a=texture2D(uNoise,wp.xz/1130.), b=texture2D(uNoise,wp.zx/235.+.31), c=texture2D(uNoise,wp.xz/41.+.17), d=texture2D(uNoise,wp.zx/9.5);
          c=mix(c,d,.38*smoothstep(380.,60.,dist));
          vec2 mu=wp.xz/${AREA.toFixed(1)}+.5; float inside=step(max(abs(mu.x-.5),abs(mu.y-.5)),.499);
          vec4 mk=texture2D(uMask,mu)*inside; mk.g=mix(smoothstep(.42,.62,a.g)*smoothstep(.72,.86,ny)*step(8.,wp.y),mk.g,inside);
          // Dik yüzeyde yandan izdüşüm, kayada katman ve çatlak.
          vec2 ru=vec2(abs(gWn.x)>abs(gWn.z)?wp.z:wp.x,wp.y*1.7);
          vec4 r1=texture2D(uNoise,ru/74.), r2=texture2D(uNoise,ru/17.);
          vec3 rock=vec3((.5+.46*r1.g)*(.74+.46*r2.g)*(1.-.34*smoothstep(.5,.95,r1.a)));
          vec3 col; float rough=.95;
          ${BIOME[biome]}
          vec3 dirt=mix(uC0,uC3,.45)*(.58+.5*c.g);
          col=mix(col,${biome === 'kar' ? 'mix(col,dirt,.35)' : 'dirt'},smoothstep(.1,.75,mk.b+(c.g-.5)*.3)*.85);
          float rd=smoothstep(.30,.62,mk.r);
          col=mix(col,dirt*.95,smoothstep(.06,.3,mk.r)*.7);
          vec3 tar=${biome === 'yesil' ? 'vec3(.125,.125,.128)' : biome === 'kar' ? 'vec3(.40,.43,.47)' : 'vec3(.46,.335,.225)'}*(.8+.4*c.g);
          col=mix(col,tar,rd*(${biome === 'yesil' ? 'smoothstep(.5,.75,mk.r)' : '1.'}));
          // Bulut gölgeleri yavaşça yer değiştirir.
          float cs=texture2D(uNoise,wp.xz/2600.+vec2(uTime*.0016,uTime*.0009)).g;
          col*=1.-.30*smoothstep(.5,.68,cs);
          diffuseColor.rgb=col; gRough=rough; gRk=smoothstep(.86,.6,ny);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
        .replace('#include <normal_fragment_maps>', `
          vec2 n1=texture2D(uNormal,wp.xz/47.).xy*2.-1., n2=texture2D(uNormal,wp.zx/12.+.3).xy*2.-1.;
          vec2 n3=texture2D(uNormal,ru/38.).xy*2.-1.;
          float fade=smoothstep(1500.,120.,dist), near=smoothstep(300.,40.,dist), soft=smoothstep(.1,.5,gRough);
          vec3 bump=vec3(n1.x*.16*fade+n2.x*.26*near,0.,n1.y*.16*fade+n2.y*.26*near)*(1.-gRk)*soft;
          vec3 side=abs(gWn.x)>abs(gWn.z)?vec3(0.,n3.y,n3.x):vec3(n3.x,n3.y,0.);
          bump+=side*gRk*.95*fade;
          normal=normalize(normal+(viewMatrix*vec4(bump,0.)).xyz);`);
    });
    this.own.push(mat);
    this.add(new THREE.Mesh(g, mat), false);
  }

  private water(m: MapDef): void {
    const depth = new THREE.DataTexture(this.layout.depth, MASK_N, MASK_N, THREE.RedFormat);
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    depth.unpackAlignment = 1;
    depth.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({
      fog: true, transparent: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...air, base: { value: new THREE.Color(m.look.water) }, top: { value: new THREE.Color(m.look.skyTop) }, uDepth: { value: depth }, sea: { value: m.id === 'ada' ? 1 : 0.3 } },
      vertexShader: `varying vec3 w;
        #include <fog_pars_vertex>
        void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; vec4 mvPosition=viewMatrix*p; gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `varying vec3 w; uniform float uTime,sea; uniform vec3 base,top; uniform sampler2D uDepth,uNoise,uNormal;
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          vec3 v=cameraPosition-w; float dist=length(v); v/=dist;
          vec2 mu=w.xz/${AREA.toFixed(1)}+.5; float in_=step(max(abs(mu.x-.5),abs(mu.y-.5)),.499);
          float dep=mix(${m.id === 'ada' ? '1.' : '.5'},texture2D(uDepth,mu).r,in_);
          vec2 n=(texture2D(uNormal,w.xz/38.+uTime*vec2(.011,.017)).xy+texture2D(uNormal,w.zx/71.+uTime*vec2(-.009,.012)).xy-1.);
          n+=(texture2D(uNormal,w.xz/11.+uTime*vec2(.05,-.03)).xy-.5)*smoothstep(500.,40.,dist);
          n+=(texture2D(uNormal,w.xz/310.+uTime*.002).xy-.5)*1.2;
          float amp=mix(.34,.1,smoothstep(100.,2200.,dist))*(.5+.5*sea);
          vec3 N=normalize(vec3(n.x*amp,1.,n.y*amp));
          float f=.02+.98*pow(1.-max(dot(N,v),0.),5.);
          vec3 r=reflect(-v,N); r.y=abs(r.y);
          float ry=exp(-r.y*5.2);
          vec3 sky=mix(top,mix(uCool,uHaze,smoothstep(-.7,.85,dot(r,uSunD))),ry)+uSunC*pow(max(dot(r,uSunD),0.),7.)*.25*ry;
          vec3 shallow=base*vec3(1.9,2.1,1.8)+vec3(.02,.04,.03)*sea;
          vec3 c=mix(mix(shallow,base,smoothstep(0.,.75,dep))*(.8+.3*dot(uSunC,vec3(.33))),sky,f);
          float g=max(dot(r,uSunD),0.);
          c+=uSunC*(pow(g,900.)*9.+pow(g,140.)*.55)*smoothstep(-.02,.1,uSunD.y);
          float fn=texture2D(uNoise,w.xz/13.+uTime*.02).g, sw=.5+.5*sin(dep*70.-uTime*1.1+fn*5.);
          float foam=smoothstep(.13,.0,dep)*smoothstep(.42,.72,fn*.6+sw*.45)*in_*sea;
          float cap=step(.5,sea)*smoothstep(.80,.93,texture2D(uNoise,w.xz/29.+uTime*.012).g*.6+texture2D(uNoise,w.xz/190.).r*.4)*sea*smoothstep(1500.,300.,dist)*.6;
          c=mix(c,vec3(.85,.9,.92)*(.35+.65*dot(uSunC,vec3(.33))),clamp(foam+cap,0.,1.)*.8);
          gl_FragColor=vec4(c,max(smoothstep(.0,.13,dep),f));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.own.push(mat, depth);
    this.add(new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2), mat), false, false);
  }

  // ---------- Bitki örtüsü ----------

  /** Örnekleri karelere böler; kare dışındakiler ve gölgeye girmeyenler hiç çizilmez. */
  private scatter(geo: THREE.BufferGeometry, mat: THREE.Material, items: { x: number; z: number; m: THREE.Matrix4; c: THREE.Color }[], cast = true, cells = 7): void {
    const map = new Map<number, typeof items>();
    for (const it of items) {
      const k = Math.floor((it.x / AREA + 0.5) * cells) * 100 + Math.floor((it.z / AREA + 0.5) * cells);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(it);
    }
    for (const list of map.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); });
      mesh.computeBoundingSphere();
      this.add(mesh, cast);
    }
  }

  private vegetation(m: MapDef): void {
    const rnd = mulberry32(77), L = this.layout, snow = m.look.snow, desert = m.id === 'kanyon';
    const shade = (g: THREE.BufferGeometry, f: (y: number, r: number) => number) => {
      const p = g.attributes.position, col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) col.fill(f(p.getY(i), Math.hypot(p.getX(i), p.getZ(i))), i * 3, i * 3 + 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    const skirts: THREE.BufferGeometry[] = [];
    const tiers = this.lite ? 4 : 6;
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers, r = 0.25 * (1 - t * 0.82), h = (1.5 / tiers) * (1 - t * 0.25);
      const g = new THREE.ConeGeometry(r, h, 7, 1, true).rotateY(i * 1.3).translate(0, 0.08 + t * 0.86 + h / 2 - 0.02, 0);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (t > 0.5 ? 1 : 2) + i * 0.37);
      skirts.push(g);
    }
    const conifer = shade(mergeGeometries(skirts), (y, r) => 0.5 + 0.35 * y + r * 1.2);
    // Yakındaki karelerde ayrıntılı, uzaktakilerde sade taç kullanılır.
    const crown = (detail: number) => {
    const blobs: THREE.BufferGeometry[] = [], rnd = mulberry32(5);
    for (let i = 0; i < 6; i++) {
      const a = (i / 5) * 6.28, far = i === 5 ? 0 : 0.2, r = i === 5 ? 0.3 : 0.2 + rnd() * 0.07;
      const g = new THREE.IcosahedronGeometry(r * (detail ? 1 : 1.12), detail);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const w = 1 + 0.32 * Math.sin(p.getX(k) * 31 + i) * Math.sin(p.getY(k) * 27 + i * 2) + 0.16 * Math.sin(p.getZ(k) * 43);
        p.setXYZ(k, p.getX(k) * w, p.getY(k) * w * 0.86, p.getZ(k) * w);
        (g.attributes.uv as THREE.BufferAttribute).setXY(k, Math.atan2(p.getZ(k), p.getX(k)) * 0.4, p.getY(k) * 2.6);
        // Yuvarlak taç: ışık tek tek yüzlere değil bütün kütleye vurur.
        const nv = new THREE.Vector3().fromBufferAttribute(p, k).normalize();
        (g.attributes.normal as THREE.BufferAttribute).setXYZ(k, nv.x, nv.y, nv.z);
      }
      blobs.push(g.translate(Math.cos(a) * far, 0.5 + (i === 5 ? 0.2 : (i % 2) * 0.12), Math.sin(a) * far));
    }
      return shade(mergeGeometries(blobs), (y, r) => 0.32 + 0.62 * y + r * 0.35);
    };
    const broad = crown(0);
    const foliage = (tex: THREE.Texture, key: string) => {
      const mat = airy(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide }), key, (s) => {
        // Yaprak kütlesi: normali yukarı eğ, arkadan gelen ışığı geçir.
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal+(viewMatrix*vec4(0.,.75,0.,0.)).xyz);');
      });
      this.own.push(mat);
      return mat;
    };
    const cM = foliage(this.tx(snow ? 'ns' : 'n', () => needleTexture(snow)), 'leaf'), bM = foliage(this.tx('l', leafTexture), 'leaf');
    const base = new THREE.Color(m.look.tree), cones: Parameters<World['scatter']>[2] = [], broads: typeof cones = [];
    const want = Math.round(m.look.trees * (this.lite ? 0.42 : 1));
    const o = new THREE.Object3D();
    const place = (x: number, z: number, y: number, round: boolean, s: number) => {
      o.position.set(x, y - 0.4, z);
      o.rotation.set((rnd() - 0.5) * 0.08, rnd() * 6.28, (rnd() - 0.5) * 0.08);
      o.scale.set(s * (0.85 + rnd() * 0.4), s * (0.85 + rnd() * 0.35), s * (0.85 + rnd() * 0.4));
      o.updateMatrix();
      const c = base.clone().multiplyScalar(2.1).offsetHSL((rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.12, (rnd() - 0.5) * 0.1);
      if (round && !desert) c.offsetHSL(rnd() * 0.02 - 0.015, 0.03, 0.04);
      (round ? broads : cones).push({ x, z, m: o.matrix.clone(), c });
    };
    for (let tries = 0; cones.length + broads.length < want && tries < want * 14; tries++) {
      const x = (rnd() - 0.5) * AREA * 0.99, z = (rnd() - 0.5) * AREA * 0.99, f = L.at(x, z, 1);
      if (rnd() > f * 0.95 + 0.012 || L.at(x, z, 0) > 0.1 || L.at(x, z, 3) > 0.05 || L.at(x, z, 2) > 0.3) continue;
      const y = m.height(x, z);
      if (y < 5.5 || m.flats.some((t) => !t.town && Math.hypot(x - t.x, z - t.z) < t.r * 0.95)) continue;
      const round = desert || (m.id === 'vadi' ? y < 55 + rnd() * 50 : m.id === 'ada' ? rnd() < 0.62 : false);
      place(x, z, y, round, desert ? 3 + rnd() * 4 : round ? 10 + rnd() * 8 : 14 + rnd() * 13);
    }
    // Bahçe ve sokak ağaçları.
    for (const b of L.buildings) if (rnd() < (snow || desert ? 0.25 : 0.6)) {
      const a = rnd() * 6.28, x = b.x + Math.cos(a) * 12.5, z = b.z + Math.sin(a) * 12.5;
      if (L.at(x, z, 0) < 0.1) place(x, z, m.height(x, z), !snow, 6 + rnd() * 5);
    }
    const from = this.group.children.length;
    if (cones.length) this.scatter(conifer, cM, cones);
    if (broads.length) this.scatter(broad, bM, broads);
    if (!this.lite) this.crowns = [broad, crown(1)];
    this.trees = this.group.children.slice(from) as THREE.InstancedMesh[];
    if (this.thinned) this.thin();

    const rock = new THREE.IcosahedronGeometry(1, 2), rp = rock.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(rp, i), w = 0.72 + 0.3 * Math.sin(v.x * 3.1 + 1) * Math.sin(v.y * 4.3) + 0.2 * Math.sin(v.z * 5.7 + v.x * 2);
      rp.setXYZ(i, v.x * w, v.y * w * 0.72, v.z * w);
    }
    rock.computeVertexNormals();
    const rM = airy(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.4 })), rocks: typeof cones = [], rc = new THREE.Color(m.look.ground[desert ? 2 : 3]);
    this.own.push(rM);
    for (let i = 0; i < (this.lite ? 260 : 700); i++) {
      const x = (rnd() - 0.5) * 2300, z = (rnd() - 0.5) * 2300, y = m.height(x, z);
      if (y < -2 || L.at(x, z, 0) > 0.05 || L.at(x, z, 2) > 0.1 || L.at(x, z, 3) > 0.05 || m.flats.some((t) => Math.hypot(x - t.x, z - t.z) < t.r)) continue;
      const s = 0.8 + rnd() * rnd() * 7;
      o.position.set(x, y, z); o.rotation.set(rnd(), rnd() * 6, rnd()); o.scale.set(s * (0.8 + rnd() * 0.7), s, s); o.updateMatrix();
      rocks.push({ x, z, m: o.matrix.clone(), c: rc.clone().offsetHSL(0, 0, (rnd() - 0.5) * 0.12) });
    }
    this.scatter(rock, rM, rocks, true, 4);
  }

  // ---------- Yerleşim ----------

  private town(m: MapDef): void {
    const B = this.layout.buildings, rnd = mulberry32(13), o = new THREE.Object3D();
    if (!B.length) return;
    const night = m.look.snow, kind = m.id === 'kanyon' ? 'kerpic' : m.id === 'kutup' ? 'ahsap' : 'apartman';
    const walls = airy(new THREE.MeshStandardMaterial({ map: this.tx(kind, () => facadeTexture(kind)), roughness: 0.9, envMapIntensity: 0.6 }), `wall${night}`, (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 fUv; varying float fUp; varying float fSeed;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vec3 op=position*sc;
          fUp=normal.y; fSeed=fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.071);
          vec2 cell=vec2(3.4,3.2); fUv=(abs(normal.x)>.5?op.zy+vec2(sc.z*.5,0.):op.xy+vec2(sc.x*.5,0.))/cell;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 fUv; varying float fUp; varying float fSeed; float gGlass; uniform sampler2D uNoise;')
        .replace('#include <map_fragment>', `vec4 tx=texture2D(map,fUv*.25+floor(fSeed*4.)*.25);
          gGlass=0.; if(fUp>.5) tx.rgb=vec3(.42,.41,.40)*(.7+.6*texture2D(uNoise,fUv*.12).g);
          else { gGlass=1.-smoothstep(.05,.13,dot(tx.rgb,vec3(.33))); tx.rgb*=mix(.55,1.,smoothstep(0.,1.1,fUv.y)); }
          diffuseColor.rgb*=tx.rgb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.12,gGlass);')
        .replace('#include <emissivemap_fragment>', night ? `
          float lamp=step(.45,fract(sin(dot(floor(fUv),vec2(12.9,78.2))+fSeed*91.)*4375.5));
          totalEmissiveRadiance+=gGlass*lamp*vec3(2.6,1.35,.45);` : '');
    });
    const roofs = airy(new THREE.MeshStandardMaterial({ map: this.tx('roof', roofTexture), roughness: 0.85, envMapIntensity: 0.5 }));
    const flat = airy(new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.5 }));
    this.own.push(walls, roofs, flat);

    const gable = new THREE.BufferGeometry(), v: number[] = [], uv: number[] = [];
    const quad = (p: number[][], t: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) { v.push(...p[i]); uv.push(...t[i]); } };
    // Kırma çatı: dört eğimli yüz.
    const e = 0.5, r = 0.18;
    quad([[-e, 0, e], [e, 0, e], [e - r, 1, 0], [-e + r, 1, 0]], [[0, 0], [1.6, 0], [1.3, 0.9], [0.3, 0.9]]);
    quad([[e, 0, -e], [-e, 0, -e], [-e + r, 1, 0], [e - r, 1, 0]], [[0, 0], [1.6, 0], [1.3, 0.9], [0.3, 0.9]]);
    quad([[e, 0, e], [e, 0, -e], [e - r, 1, 0], [e - r, 1, 0]], [[0, 0], [1.4, 0], [0.7, 0.9], [0.7, 0.9]]);
    quad([[-e, 0, -e], [-e, 0, e], [-e + r, 1, 0], [-e + r, 1, 0]], [[0, 0], [1.4, 0], [0.7, 0.9], [0.7, 0.9]]);
    gable.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    gable.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    gable.computeVertexNormals();

    const wI: Parameters<World['scatter']>[2] = [], rI: typeof wI = [], fI: typeof wI = [];
    const pal = { apartman: ['#e9dcc4', '#dfe0dc', '#d9b999', '#e6cdb0', '#c9d0cf', '#efe9dc'], kerpic: ['#d9b58a', '#cfa679', '#e0c49f', '#c99a70'], ahsap: ['#8a4438', '#d9d6cf', '#5e7283', '#a98a5a', '#6d4b3a'] }[kind];
    const push = (list: typeof wI, c: THREE.Color) => { o.updateMatrix(); list.push({ x: o.position.x, z: o.position.z, m: o.matrix.clone(), c }); };
    for (const b of B) {
      const tint = new THREE.Color(pal[Math.floor(b.tint * pal.length)]).multiplyScalar(0.92 + rnd() * 0.12);
      const lean = b.kind === 'yikik' ? 0.24 : 0;
      o.position.set(b.x, b.y - 1.2, b.z);
      o.rotation.set((rnd() - 0.5) * lean, b.rot, (rnd() - 0.5) * lean);
      o.scale.set(b.w, b.h + 1.2, b.d);
      push(wI, tint);
      if (b.kind === 'yikik') {
        for (let i = 0; i < 16; i++) {
          const s = 0.8 + rnd() * 3.4;
          // Moloz yığını: ortada yüksek, kenara doğru yere iner.
          const px = (rnd() - 0.5) * b.w * 1.7, pz = (rnd() - 0.5) * b.d * 1.7;
          o.position.set(b.x + px, b.y + 0.4 + rnd() * 1.6 * Math.max(0, 1 - Math.hypot(px, pz) / (b.w * 0.85)), b.z + pz);
          o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
          o.scale.set(s * 1.6, 0.4 + rnd() * 0.8, s);
          push(fI, new THREE.Color(rnd() < 0.2 ? m.look.roof[b.roof] : '#9b948a').offsetHSL(0, 0, (rnd() - 0.5) * 0.16));
        }
        continue;
      }
      o.translateY(b.h + 1.2);
      if (b.kind === 'ev' || (kind === 'apartman' && b.tint < 0.5)) {
        o.scale.set(b.w * 1.14, (kind === 'ahsap' ? 0.62 : 0.34) * Math.min(b.w, b.d), b.d * 1.14);
        const c = new THREE.Color(m.look.roof[b.roof]).multiplyScalar(1.25);
        push(rI, night ? c.lerp(new THREE.Color('#e6edf5'), 0.8).multiplyScalar(1.8) : c);
      } else {
        // Düz dam: parapet, asansör kulesi ve su deposu.
        const at = o.position.clone();
        for (const [sx, sz, px, pz] of [[b.w, 0.35, 0, b.d / 2], [b.w, 0.35, 0, -b.d / 2], [0.35, b.d, b.w / 2, 0], [0.35, b.d, -b.w / 2, 0]]) { o.position.copy(at); o.translateX(px); o.translateZ(pz); o.scale.set(sx, 1.7, sz); push(fI, tint.clone().multiplyScalar(0.85)); }
        o.position.copy(at); o.translateX(b.w * 0.2); o.scale.set(3, 3.6, 3); push(fI, tint.clone().multiplyScalar(0.9));
        o.position.copy(at); o.translateX(-b.w * 0.25); o.translateZ(b.d * 0.2); o.translateY(0.8); o.scale.set(1.6, 1.4, 1.6); push(fI, new THREE.Color('#d8dbdc'));
      }
    }
    for (const c of this.layout.cars) {
      const y = m.height(c.x, c.z), paint = new THREE.Color(['#d8dadb', '#2d3033', '#8c2f2a', '#3c5878', '#9a9c9d', '#c9c4b8'][Math.floor(rnd() * 6)]);
      o.rotation.set(0, c.rot, 0);
      o.position.set(c.x, y + 0.85, c.z); o.scale.set(1.8, 0.85, 4.3); push(fI, paint);
      o.position.set(c.x, y + 1.5, c.z); o.scale.set(1.55, 0.65, 2.2); push(fI, new THREE.Color('#1c2126'));
    }
    const box = new THREE.BoxGeometry(1, 1, 1), tall = box.clone().translate(0, 0.5, 0);
    this.scatter(tall, walls, wI, true, 5);
    if (rI.length) this.scatter(gable, roofs, rI, true, 5);
    if (fI.length) this.scatter(box, flat, fI, true, 5);

    // Her kasabaya cami ya da kule: uzaktan tanınan bir siluet.
    if (m.id === 'vadi' || m.id === 'ada') for (const t of m.flats.filter((f) => f.town)) {
      const x = t.x + 27, z = t.z - 27, y = m.height(x, z), stone = new THREE.MeshStandardMaterial({ color: '#d9d2c2', roughness: 0.85 }), lead = new THREE.MeshStandardMaterial({ color: '#6d7780', roughness: 0.5, metalness: 0.4 });
      airy(stone); airy(lead);
      this.own.push(stone, lead);
      const put = (g: THREE.BufferGeometry, mt: THREE.Material, px: number, py: number, pz: number) => { const q = this.add(new THREE.Mesh(g, mt)); q.position.set(x + px, y + py, z + pz); };
      put(new THREE.BoxGeometry(17, 10, 17), stone, 0, 4, 0);
      put(new THREE.CylinderGeometry(7.4, 7.6, 2.4, 24), stone, 0, 10, 0);
      put(new THREE.SphereGeometry(7.4, 28, 14, 0, 6.3, 0, Math.PI / 2), lead, 0, 11, 0);
      put(new THREE.CylinderGeometry(1.15, 1.4, 30, 14), stone, 11, 15, 8);
      put(new THREE.CylinderGeometry(2, 1.5, 1.6, 14), stone, 11, 25, 8);
      put(new THREE.ConeGeometry(1.4, 7, 14), lead, 11, 33.5, 8);
    }
    for (const q of m.objectives) if (q.type === 'guard' && m.id === 'kanyon') {
      const paint = airy(new THREE.MeshStandardMaterial({ color: '#d9d8d2', roughness: 0.6 })), cab = airy(new THREE.MeshStandardMaterial({ color: '#3a6f86', roughness: 0.45 })), tyre = airy(new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.95 }));
      this.own.push(paint, cab, tyre);
      for (let i = 0; i < 5; i++) {
        const g = new THREE.Group(), x = q.x - 60 + i * 21, z = q.z + 109;
        g.position.set(x, m.height(x, z), z);
        const part = (s: [number, number, number], p: [number, number, number], mt: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(...s), mt); b.position.set(...p); b.castShadow = true; g.add(b); };
        part([7.4, 3, 2.6], [0, 2.7, 0], paint); part([2.3, 2.5, 2.5], [5.1, 2.3, 0], cab);
        for (const wx of [-2.6, -1.3, 4.9]) part([1, 1, 2.7], [wx, 0.6, 0], tyre);
        this.group.add(g);
      }
    }
  }

  private bridges(): void {
    const stone = airy(new THREE.MeshStandardMaterial({ color: '#a39d90', roughness: 0.92 })), tar = airy(new THREE.MeshStandardMaterial({ color: '#4a4a4c', roughness: 0.95 }));
    this.own.push(stone, tar);
    for (const { a, b } of this.layout.bridges) {
      const g = new THREE.Group(), A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
      const add = (s: [number, number, number], mt: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(...s), mt); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); };
      g.position.copy(A).lerp(B, 0.5);
      g.lookAt(B);
      add([9, 1.1, L + 8], stone, 0, -0.7, 0);
      add([7.4, 0.2, L + 8], tar, 0, -0.05, 0);
      for (const s of [-1, 1]) add([0.4, 1.1, L + 6], stone, s * 4.3, 0.3, 0);
      const n = Math.max(1, Math.round(L / 17));
      for (let i = 1; i < n; i++) add([7, 18, 2], stone, 0, -10, (i / n - 0.5) * L);
      this.group.add(g);
    }
  }

  private base(m: MapDef): void {
    const [x, z] = m.base, y = m.height(x, z), g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -Math.atan2(-x, z);
    const std = (color: string, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) => { const q = airy(new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.6, ...extra })); this.own.push(q); return q; };
    const add = (geo: THREE.BufferGeometry, mt: THREE.Material, px = 0, py = 0, pz = 0, parent: THREE.Object3D = g) => {
      const q = new THREE.Mesh(geo, mt);
      q.position.set(px, py, pz);
      q.castShadow = q.receiveShadow = true;
      parent.add(q);
      return q;
    };
    const tar = std('#8b8a86', 0.95), steel = std('#7b8388', 0.5, { metalness: 0.45 }), white = std('#dcd9d0'), dark = std('#23282c', 0.6), glass = std('#1c2c34', 0.08, { metalness: 0.3 });
    const strip = std('#ffffff', 0.92, { map: this.tx('run', runwayTexture) });
    add(new THREE.PlaneGeometry(24, 192).rotateX(-Math.PI / 2), strip, 0, 0.55, 0).castShadow = false;
    add(new THREE.BoxGeometry(30, 1, 198), tar, 0, 0, 0);
    add(new THREE.BoxGeometry(56, 0.9, 74), tar, 42, 0, -12);
    add(new THREE.BoxGeometry(30, 0.9, 10), tar, 22, 0, 40);
    for (const k of [0, 1, 2]) {
      const arch = add(new THREE.CylinderGeometry(9.5, 9.5, 24, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), std('#99a19f', 0.55, { side: THREE.DoubleSide, metalness: 0.35 }), 56, 0.4, -36 + k * 23);
      arch.name = 'hangar';
      add(new THREE.CircleGeometry(9.4, 24, 0, Math.PI).rotateY(Math.PI / 2), white, 67.8, 0.4, -36 + k * 23);
      add(new THREE.BoxGeometry(0.4, 6.4, 13), dark, 44.3, 3.4, -36 + k * 23);
    }
    add(new THREE.BoxGeometry(22, 7, 13), white, -34, 3.5, 22);
    add(new THREE.BoxGeometry(22.2, 1.7, 13.2), glass, -34, 4.4, 22);
    add(new THREE.CylinderGeometry(2.9, 3.5, 24, 16), white, -32, 12, 4);
    add(new THREE.CylinderGeometry(5.6, 4.5, 4.4, 8), glass, -32, 26, 4);
    add(new THREE.CylinderGeometry(6.2, 6.2, 0.7, 8), dark, -32, 28.5, 4);
    add(new THREE.CylinderGeometry(0.14, 0.2, 12, 6), steel, -32, 34, 4);
    // Lidere bakan veri bağı anteni.
    add(new THREE.CylinderGeometry(0.7, 1.1, 9, 10), steel, -36, 11, 24);
    const dish = add(new THREE.SphereGeometry(4.6, 26, 10, 0, 6.3, 0, 0.95), std('#e2e1dc', 0.6, { side: THREE.DoubleSide }), -36, 19, 24);
    dish.rotation.x = 2.3;
    for (let i = 0; i < 4; i++) for (const k of [0, 1]) add(new THREE.BoxGeometry(6, 2.5, 2.4), std(['#5d6a55', '#8a5a3c', '#46606f', '#7d7a70'][i], 0.7), -44 + k * 7, 1.6, -30 + i * 5);
    for (const [px, pz] of [[30, 12], [30, 5], [-22, 40]]) { add(new THREE.BoxGeometry(2.2, 1.7, 5.4), std('#5c6350', 0.7), px, 1.6, pz); add(new THREE.BoxGeometry(2, 1, 2), glass, px, 2.7, pz - 0.6); }
    const lamp = new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(m.look.snow ? 5 : 1.6, m.look.snow ? 3.4 : 1.2, m.look.snow ? 1.4 : 0.6) });
    this.own.push(lamp);
    for (const s of [-1, 1]) for (let i = -8; i <= 8; i++) add(new THREE.SphereGeometry(0.28, 6, 5), lamp, s * 13.5, 0.9, i * 11.5).castShadow = false;
    this.sock.clear();
    this.sock.position.set(18, 7, 62);
    add(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), steel, 18, 3.5, 62);
    const cloth = add(new THREE.CylinderGeometry(0.35, 0.8, 5, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, -2.6), std('#d8662c', 0.9, { side: THREE.DoubleSide }), 0, 0, 0, this.sock);
    cloth.name = 'sock';
    this.sock.rotation.y = Math.atan2(-m.wind[0], -m.wind[1]) - g.rotation.y;
    g.add(this.sock);
    this.group.add(g);
  }

  private boats(m: MapDef): void {
    const rnd = mulberry32(8), hull = airy(new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.5 })), wood = airy(new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 0.8 })), blue = airy(new THREE.MeshStandardMaterial({ color: '#2f5f86', roughness: 0.6 }));
    this.own.push(hull, wood, blue);
    for (let i = 0, t = 0; i < 16 && t < 400; t++) {
      const x = (rnd() - 0.5) * 1900, z = (rnd() - 0.5) * 1900, h = m.height(x, z);
      if (h > -3 || h < -16) continue;
      i++;
      const b = boat(hull, rnd() < 0.5 ? wood : blue);
      b.position.set(x, 0, z);
      b.rotation.y = rnd() * 6.3;
      this.group.add(b);
    }
  }
}

/** Küçük balıkçı teknesi. */
export function boat(hull: THREE.Material, deck: THREE.Material): THREE.Group {
  const g = new THREE.Group(), s = new THREE.Shape();
  s.moveTo(0, 5.6); s.quadraticCurveTo(2, 3, 1.9, -0.5); s.lineTo(1.6, -4.6); s.lineTo(-1.6, -4.6); s.lineTo(-1.9, -0.5); s.quadraticCurveTo(-2, 3, 0, 5.6);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, z = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(0, y, z); q.castShadow = true; g.add(q); };
  add(new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.2, bevelSegments: 2 }).rotateX(-Math.PI / 2), hull, -0.3);
  add(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.88, 1, 0.9), deck, 1.36);
  add(new THREE.BoxGeometry(2.2, 1.9, 2.4), hull, 2.4, 1.4);
  add(new THREE.BoxGeometry(2.5, 0.2, 2.8), deck, 3.45, 1.4);
  add(new THREE.CylinderGeometry(0.06, 0.08, 4.6, 6), deck, 5, 1);
  return g;
}
