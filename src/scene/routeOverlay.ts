import * as THREE from 'three';
import type { Aircraft, Mission } from '../types';
import { legPoints } from '../sim/navigation';
import { terrainHeight } from '../sim/terrain';
import { FOG_GLSL, type SharedUniforms } from './themes';

const MAX = 160;
const PAPER = '#e8eef0';

/** Seçili aracın rotası, nokta işaretleri, irtifa çubukları, görev ve yerleştirme imleçleri. */
export class RouteOverlay {
  group = new THREE.Group();
  private line: THREE.Line;
  private linePos = new Float32Array(MAX * 3);
  private lineDist = new Float32Array(MAX);
  private pins: THREE.Group[] = [];
  private stems: THREE.LineSegments;
  private stemPos: Float32Array;
  private stemCol: Float32Array;
  private cursor: THREE.Group;
  private missionPillars: THREE.Mesh[] = [];
  private pillarMat: THREE.ShaderMaterial;
  private stemColor = new THREE.Color();

  constructor(u: SharedUniforms, fleetSize: number) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    geo.setAttribute('aDist', new THREE.BufferAttribute(this.lineDist, 1));
    const lineMat = new THREE.ShaderMaterial({
      uniforms: { ...u, uColor: { value: new THREE.Color(PAPER) } },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float aDist; varying float vL; void main(){ vL = aDist; gl_Position = projectionMatrix * viewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vL; uniform float uTime; uniform vec3 uColor; void main(){ if (fract(vL / 16.0 - uTime * 0.9) > 0.58) discard; gl_FragColor = vec4(uColor, 0.85); }`,
    });
    this.line = new THREE.Line(geo, lineMat);
    this.line.frustumCulled = false;
    this.group.add(this.line);

    for (let i = 0; i < 8; i++) {
      const pin = this.makePin(PAPER);
      this.pins.push(pin);
      this.group.add(pin);
    }

    this.stemPos = new Float32Array(fleetSize * 6);
    this.stemCol = new Float32Array(fleetSize * 6);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.stemPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.stemCol, 3));
    this.stems = new THREE.LineSegments(
      sg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.stems.frustumCulled = false;
    this.group.add(this.stems);

    this.cursor = this.makePin('#7dffcf');
    this.group.add(this.cursor);

    this.pillarMat = new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying float vH; varying float vD; void main(){ vH = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vH; varying float vD; uniform float uTime; ${FOG_GLSL}
        void main(){ float b = 0.35 + 0.65 * smoothstep(0.75, 1.0, fract(vH * 3.0 - uTime * 0.6)); gl_FragColor = vec4(vec3(0.3,1.0,0.72) * b * (1.0 - vH) * 0.55 * (1.0 - fogFactor(vD)), 1.0); }`,
    });
  }

  private makePin(color: string): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(4), mat);
    diamond.name = 'head';
    const ring = new THREE.Mesh(new THREE.RingGeometry(9, 10.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.name = 'ring';
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1, 6).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }));
    stem.name = 'stem';
    g.add(diamond, ring, stem);
    g.visible = false;
    return g;
  }

  private placePin(pin: THREE.Group, x: number, z: number, alt: number, spin: number): void {
    const ground = Math.max(0, terrainHeight(x, z)) + 0.8;
    pin.visible = true;
    pin.position.set(x, 0, z);
    const [head, ring, stem] = pin.children;
    head.position.y = alt;
    head.rotation.y = spin;
    ring.position.y = ground;
    stem.position.y = ground;
    stem.scale.y = Math.max(1, alt - ground);
  }

  setCursor(p: { x: number; z: number } | null, alt: number, time: number): void {
    if (p) this.placePin(this.cursor, p.x, p.z, alt, time * 1.5);
    else this.cursor.visible = false;
  }

  update(fleet: readonly Aircraft[], colorOf: (ac: Aircraft) => string, sel: Aircraft | undefined, missions: readonly Mission[], hideOwn: boolean, time: number): void {
    fleet.forEach((ac, i) => {
      const ground = Math.max(0, terrainHeight(ac.pos.x, ac.pos.z));
      this.stemPos.set([ac.pos.x, ac.pos.y, ac.pos.z, ac.pos.x, ground, ac.pos.z], i * 6);
      const k = hideOwn && ac === sel ? 0 : ac === sel ? 0.9 : 0.4;
      this.stemColor.set(colorOf(ac)).multiplyScalar(k);
      this.stemCol.set([...this.stemColor.toArray(), ...this.stemColor.clone().multiplyScalar(0.35).toArray()], i * 6);
    });
    this.stems.geometry.attributes.position.needsUpdate = true;
    this.stems.geometry.attributes.color.needsUpdate = true;

    for (const p of this.pins) p.visible = false;
    const flying = sel && (sel.phase === 'enroute' || sel.phase === 'loiter' || sel.phase === 'padClimb' || sel.phase === 'takeoff');
    this.line.visible = !!flying;
    if (sel && flying) {
      let n = 0;
      let dist = 0;
      let prev = { x: sel.pos.x, y: sel.pos.y, z: sel.pos.z };
      const push = (x: number, y: number, z: number) => {
        if (n >= MAX) return;
        dist += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
        this.linePos.set([x, y, z], n * 3);
        this.lineDist[n] = dist;
        prev = { x, y, z };
        n++;
      };
      push(prev.x, prev.y, prev.z);
      sel.waypoints.slice(0, this.pins.length).forEach((w, i) => {
        const alt = Math.max(w.alt ?? sel.layerAlt, terrainHeight(w.x, w.z) + 46);
        const from = { x: prev.x, z: prev.z, y: prev.y };
        const pts = legPoints(from.x, from.z, w.x, w.z);
        pts.forEach((p, k) => push(p.x, from.y + ((alt - from.y) * (k + 1)) / pts.length, p.z));
        this.placePin(this.pins[i], w.x, w.z, alt, time);
        this.pins[i].children[0].scale.setScalar(i === 0 ? 1.25 : 0.75);
      });
      this.line.geometry.setDrawRange(0, n);
      this.line.geometry.attributes.position.needsUpdate = true;
      this.line.geometry.attributes.aDist.needsUpdate = true;
    }

    const active = missions.filter((m) => m.state === 'enroute' || m.state === 'onStation');
    while (this.missionPillars.length < active.length) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 90, 32, 1, true).translate(0, 45, 0), this.pillarMat);
      this.missionPillars.push(p);
      this.group.add(p);
    }
    this.missionPillars.forEach((p, i) => {
      p.visible = i < active.length;
      if (p.visible) p.position.set(active[i].x, Math.max(0, terrainHeight(active[i].x, active[i].z)), active[i].z);
    });
  }
}
