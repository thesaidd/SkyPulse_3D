/** Ayrıntılı İHA modelleri. Birim metredir; burun -z yönündedir. */
import * as THREE from 'three';
import { labelTexture, skinTexture } from './textures';
import { airy } from './world';

export interface Craft3D {
  root: THREE.Group;
  /** Gövdeye göre burun kamerası konumu. */
  eye: THREE.Vector3;
  update(time: number, bank: number, pitch: number, turn: number): void;
}

type Ring = [z: number, y: number, rx: number, ry: number, power?: number];

/** Kesitlerden örülen gövde; power büyüdükçe kesit köşelenir. */
function loft(rings: Ring[], sides = 28): THREE.BufferGeometry {
  // Kesitler arası yumuşak geçiş için ara halkalar.
  const fine: Ring[] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < 5; k++) {
    const t = k / 5, p = [rings[Math.max(0, i - 1)], rings[i], rings[i + 1], rings[Math.min(rings.length - 1, i + 2)]];
    fine.push([0, 1, 2, 3, 4].map((n) => { const v = cr(p[0][n] ?? 2, p[1][n] ?? 2, p[2][n] ?? 2, p[3][n] ?? 2, t); return n >= 2 ? Math.max(0.001, v) : v; }) as unknown as Ring);
  }
  fine.push(rings[rings.length - 1]);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const len = rings[rings.length - 1][0] - rings[0][0];
  for (const [z, y, rx, ry, pw = 2] of fine) for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / pw;
    pos.push(Math.sign(c) * Math.abs(c) ** e * rx, y + Math.sign(s) * Math.abs(s) ** e * ry, z);
    uv.push(i / sides, (z - rings[0][0]) / len);
  }
  const n = sides + 1;
  for (let j = 0; j < fine.length - 1; j++) for (let i = 0; i < sides; i++) { const a = j * n + i, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Section { p: [number, number, number]; chord: number; thick: number }

/** Simetrik profilli kanat; bölümler köktekinden uca sıralanır, p hücum kenarıdır. from/to veter aralığıdır. */
function wing(sections: Section[], up: [number, number], from = 0, to = 1): THREE.BufferGeometry {
  const N = 14, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const naca = (x: number, t: number) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  sections.forEach((s, j) => {
    for (let i = 0; i <= N * 2; i++) {
      const k = i <= N ? i / N : 2 - i / N, x = from + (to - from) * (1 - Math.cos(k * Math.PI)) * 0.5, side = i <= N ? 1 : -1;
      const h = naca(x, s.thick) * side * s.chord + (side > 0 ? 0.02 : 0) * s.chord * Math.sin(Math.PI * x);
      pos.push(s.p[0] + up[0] * h, s.p[1] + up[1] * h, s.p[2] + x * s.chord);
      uv.push(j / (sections.length - 1) * 2, x * 0.4 + (side > 0 ? 0 : 0.5));
    }
  });
  const n = N * 2 + 1;
  for (let j = 0; j < sections.length - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  // Uç kapağı.
  const last = (sections.length - 1) * n;
  for (let i = 0; i < N; i++) idx.push(last + i, last + i + 1, last + n - 1 - i, last + i + 1, last + n - 2 - i, last + n - 1 - i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const std = (o: THREE.MeshStandardMaterialParameters) => airy(new THREE.MeshStandardMaterial({ envMapIntensity: 0.9, ...o }));

function kit(color: string, label: string) {
  const skin = std({ map: skinTexture(color, label), roughness: 0.48, metalness: 0.18, side: THREE.DoubleSide });
  const mats = {
    skin, trim: std({ color, roughness: 0.5, side: THREE.DoubleSide }), dark: std({ color: '#1d2124', roughness: 0.6, metalness: 0.3 }),
    lens: std({ color: '#05080b', roughness: 0.04, metalness: 0.85, envMapIntensity: 1.6 }), metal: std({ color: '#8b9094', roughness: 0.3, metalness: 0.85 }), tyre: std({ color: '#151617', roughness: 0.95 }),
    blur: new THREE.MeshBasicMaterial({ fog: false, color: '#30353a', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    mark: new THREE.MeshBasicMaterial({ fog: false, map: labelTexture(label), transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  };
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = !m.transparent;
    o.receiveShadow = !m.transparent;
    parent.add(o);
    return o;
  };
  const prop = (r: number, y: number, z: number, blades: number) => {
    const p = new THREE.Group();
    p.position.set(0, y, z);
    for (let i = 0; i < blades; i++) {
      const b = add(loft([[-0.02, 0, 0.05, 0.02], [r * 0.3, 0, 0.13, 0.025], [r * 0.8, 0, 0.1, 0.014], [r, 0, 0.03, 0.006]], 8).rotateX(-Math.PI / 2).rotateY(0.5), mats.dark, 0, 0, 0, p);
      b.rotation.z = (i / blades) * Math.PI * 2;
    }
    add(new THREE.CircleGeometry(r, 40), mats.blur, 0, 0, 0.02, p);
    add(loft([[-0.12, 0, 0.17, 0.17], [0.15, 0, 0.15, 0.15], [0.42, 0, 0.01, 0.01]], 16), mats.metal, 0, 0, 0, p);
    root.add(p);
    return p;
  };
  const lights: THREE.Mesh[] = [];
  const nav = (span: number, y: number, z: number, tail: [number, number]) => {
    const g = new THREE.SphereGeometry(0.075, 8, 6);
    add(g, new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(7, 0.25, 0.2) }), -span, y, z);
    add(g, new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(0.2, 6, 1) }), span, y, z);
    lights.push(add(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(8, 8, 8) }), 0, tail[0], tail[1]));
  };
  /** Kendi menteşesinde dönen kumanda yüzeyi. */
  const hinge = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Vector3, axis: THREE.Vector3) => {
    const o = add(g.translate(-at.x, -at.y, -at.z), m, at.x, at.y, at.z);
    axis.normalize();
    return (a: number) => o.setRotationFromAxisAngle(axis, a);
  };
  return { ...mats, root, add, prop, nav, lights, hinge };
}

/** 1. İHA: orta irtifa, uzun havada kalışlı görev uçağı. */
export function buildLeader(color: string): Craft3D {
  const k = kit(color, '01'), { add } = k;
  add(loft([[-5.5, -0.05, 0.02, 0.02], [-5.25, 0, 0.34, 0.3], [-4.5, 0.1, 0.56, 0.56], [-3.4, 0.16, 0.62, 0.66], [-1.8, 0.05, 0.56, 0.54], [0.6, 0, 0.52, 0.48], [2.6, 0.02, 0.46, 0.44], [4.2, 0.06, 0.4, 0.4], [5, 0.08, 0.27, 0.27]], 32), k.skin);
  const tips: ((a: number) => void)[] = [];
  for (const s of [-1, 1]) {
    const sec = (x: number, y: number, z: number, chord: number, thick: number): Section => ({ p: [s * x, y, z], chord, thick });
    add(wing([sec(0.2, 0.34, -1.05, 1.62, 0.16), sec(3, 0.38, -0.98, 1.36, 0.15)], [0, 1]), k.skin);
    add(wing([sec(3, 0.38, -0.98, 1.36, 0.15), sec(6.1, 0.46, -0.83, 1.12, 0.14), sec(8.9, 0.55, -0.68, 0.86, 0.13)], [0, 1], 0, 0.745), k.skin);
    add(wing([sec(8.9, 0.55, -0.68, 0.86, 0.13), sec(9.9, 0.6, -0.6, 0.72, 0.12), sec(10.15, 0.68, -0.42, 0.44, 0.1)], [0, 1]), k.trim);
    tips.push(k.hinge(wing([sec(3.05, 0.38, -0.98, 1.36, 0.15), sec(8.85, 0.55, -0.68, 0.86, 0.13)], [0, 1], 0.76, 1), k.skin, new THREE.Vector3(s * 3.05, 0.38, 0.05), new THREE.Vector3(5.8, s * 0.17, s * -0.08)));
    const up: [number, number] = [-s * 0.68, 0.73];
    const t = (d: number, z: number, chord: number): Section => ({ p: [s * d * 0.73, 0.22 + d * 0.68, z], chord, thick: 0.11 });
    add(wing([t(0.2, 3.35, 1.15), t(2.7, 4, 0.7)], up, 0, 0.7), k.skin);
    tips.push(k.hinge(wing([t(0.3, 3.38, 1.13), t(2.65, 3.99, 0.7)], up, 0.72, 1), k.trim, new THREE.Vector3(s * 0.22, 0.42, 4.19), new THREE.Vector3(1.72, s * 1.6, s * 0.3)));
    // Kanat altı elektronik podu ve taşıyıcısı.
    add(new THREE.BoxGeometry(0.07, 0.26, 0.7), k.skin, s * 2.5, 0.16, -0.35);
    add(loft([[-1.05, 0, 0.01, 0.01], [-0.85, 0, 0.13, 0.13], [0, 0, 0.17, 0.17], [0.9, 0, 0.1, 0.1], [1.05, 0, 0.02, 0.02]], 16), k.skin, s * 2.5, -0.08, -0.3);
    const leg = add(new THREE.CylinderGeometry(0.045, 0.055, 1.25, 8), k.metal, s * 0.92, -0.78, 0.35);
    leg.rotation.z = s * 0.68;
    add(new THREE.TorusGeometry(0.19, 0.085, 10, 20).rotateY(Math.PI / 2), k.tyre, s * 1.34, -1.27, 0.35);
    const mark = add(new THREE.PlaneGeometry(1.5, 0.75).rotateX(-Math.PI / 2), k.mark, s * 5.4, 0.555, -0.42);
    mark.castShadow = false;
    // Hava alığı ve soğutma ızgarası.
    add(new THREE.BoxGeometry(0.05, 0.2, 0.75), k.dark, s * 0.46, 0.14, 3.2);
    for (const y of [0.12, 0.3]) add(new THREE.CylinderGeometry(0.05, 0.06, 0.4, 8).rotateX(Math.PI / 2), k.metal, s * 0.36, y - 0.28, 4.6);
  }
  add(new THREE.CylinderGeometry(0.04, 0.05, 0.95, 8), k.metal, 0, -0.85, -3.7);
  add(new THREE.TorusGeometry(0.15, 0.07, 10, 18).rotateY(Math.PI / 2), k.tyre, 0, -1.3, -3.7);
  // Dönen elektro-optik kamera topu.
  const ball = new THREE.Group();
  ball.position.set(0, -0.66, -4.35);
  k.root.add(ball);
  add(new THREE.CylinderGeometry(0.3, 0.34, 0.22, 24), k.dark, 0, -0.42, -4.35);
  add(new THREE.SphereGeometry(0.33, 28, 20), k.skin, 0, -0.12, 0, ball);
  add(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 20).rotateX(Math.PI / 2), k.lens, 0.06, -0.12, -0.3, ball);
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 16).rotateX(Math.PI / 2), k.lens, -0.15, -0.08, -0.29, ball);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6).rotateX(Math.PI / 2), k.metal, 0.12, 0.02, -5.7);
  for (const [z, h] of [[-1.9, 0.42], [1.4, 0.34], [2.3, 0.26]]) add(new THREE.BoxGeometry(0.03, h, 0.2), k.dark, 0, 0.5 + h / 2, z);
  add(loft([[-0.5, 0, 0.02, 0.02], [-0.2, 0, 0.2, 0.1], [0.3, 0, 0.18, 0.08], [0.6, 0, 0.02, 0.01]], 14), k.dark, 0, 0.5, 0.4);
  const p = k.prop(1.35, 0.08, 5.12, 3);
  k.nav(10.12, 0.68, -0.25, [2.15, 4.4]);
  return {
    root: k.root, eye: new THREE.Vector3(0, -0.55, -5.4),
    update(time, _bank, pitch, turn) {
      p.rotation.z = time * 47;
      for (const l of k.lights) l.visible = time % 1.15 < 0.07 || (time % 1.15 > 0.16 && time % 1.15 < 0.21);
      ball.rotation.y = Math.sin(time * 0.35) * 0.9;
      ball.rotation.x = -0.35 + Math.sin(time * 0.23) * 0.15;
      tips[0](turn * 0.32); tips[2](-turn * 0.32);
      tips[1](-pitch * 0.5); tips[3](-pitch * 0.5);
    },
  };
}

/** 2. İHA: kuyruksuz, arkadan itişli uçan kanat. */
export function buildWingman(color: string): Craft3D {
  const k = kit(color, '02'), { add } = k;
  add(loft([[-3.1, -0.02, 0.02, 0.02], [-2.85, 0, 0.26, 0.2], [-2, 0.05, 0.48, 0.38, 2.3], [-0.6, 0.08, 0.6, 0.44, 2.5], [0.9, 0.08, 0.56, 0.4, 2.5], [2, 0.08, 0.36, 0.3], [2.45, 0.08, 0.2, 0.2]], 30), k.skin);
  const surf: ((a: number) => void)[] = [];
  for (const s of [-1, 1]) {
    const sec = (x: number, y: number, z: number, chord: number, thick: number): Section => ({ p: [s * x, y, z], chord, thick });
    const root = sec(0.35, 0.02, -1.75, 3.7, 0.1), mid = sec(1.4, 0.03, -0.75, 2.45, 0.1), out = sec(5.05, 0.16, 1.5, 0.98, 0.1), tip = sec(5.75, 0.2, 1.95, 0.8, 0.09);
    add(wing([root, mid], [0, 1]), k.skin);
    add(wing([mid, out], [0, 1], 0, 0.76), k.skin);
    add(wing([out, tip], [0, 1]), k.trim);
    surf.push(k.hinge(wing([mid, out], [0, 1], 0.78, 1), k.trim, new THREE.Vector3(s * 1.4, 0.03, 1.16), new THREE.Vector3(3.65, s * 0.13, s * 1.1)));
    const fin = (y: number, z: number, chord: number): Section => ({ p: [s * (5.75 + (y - 0.2) * 0.12), y, z], chord, thick: 0.1 });
    add(wing([fin(-0.18, 2.15, 0.7), fin(0.25, 1.98, 0.82), fin(1.35, 2.45, 0.42)], [1, 0]), k.trim);
    const mark = add(new THREE.PlaneGeometry(1.25, 0.62).rotateX(-Math.PI / 2), k.mark, s * 2.9, 0.25, 0.95);
    mark.castShadow = false;
    add(new THREE.BoxGeometry(0.05, 0.12, 0.6), k.dark, s * 0.56, 0.2, 0.9);
  }
  add(loft([[-0.75, 0, 0.02, 0.01], [-0.3, 0, 0.23, 0.15], [0.4, 0, 0.2, 0.12], [0.8, 0, 0.02, 0.01]], 16), k.dark, 0, 0.45, 0.4);
  add(new THREE.SphereGeometry(0.21, 24, 16), k.dark, 0, -0.28, -2.1);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 18).rotateX(Math.PI / 2 - 0.4), k.lens, 0, -0.36, -2.27);
  add(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 6).rotateX(Math.PI / 2), k.metal, 0, 0, -3.3);
  // Yardım paketi taşıyan alt göbek kapağı.
  add(new THREE.BoxGeometry(0.62, 0.12, 1.3), k.dark, 0, -0.34, -0.2);
  const p = k.prop(0.95, 0.08, 2.55, 2);
  k.nav(5.86, 0.5, 2.1, [0.62, 1.2]);
  return {
    root: k.root, eye: new THREE.Vector3(0, -0.3, -2.9),
    update(time, _bank, pitch, turn) {
      p.rotation.z = time * 61;
      for (const l of k.lights) l.visible = (time + 0.5) % 1.15 < 0.07;
      surf[0](turn * 0.3 - pitch * 0.35);
      surf[1](-turn * 0.3 - pitch * 0.35);
    },
  };
}

/** Karşı dron: dört kollu, karbon gövdeli. */
export function buildDrone(): Craft3D {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const carbon = std({ color: '#1a1c1f', roughness: 0.45, metalness: 0.35 }), red = std({ color: '#8d2018', roughness: 0.5 }), lens = std({ color: '#050608', roughness: 0.05, metalness: 0.8 });
  const blur = new THREE.MeshBasicMaterial({ fog: false, color: '#22262a', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = root) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !m.transparent; p.add(o); return o; };
  add(loft([[-1.6, 0, 0.1, 0.05], [-1.2, 0, 0.6, 0.3, 3], [0.8, 0.05, 0.7, 0.36, 3], [1.5, 0, 0.3, 0.16]], 22), carbon);
  add(new THREE.BoxGeometry(0.75, 0.28, 1.2), red, 0, 0.38, 0.1);
  add(new THREE.SphereGeometry(0.26, 18, 12), lens, 0, -0.26, -1.15);
  const rotors: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4, x = Math.cos(a) * 2.6, z = Math.sin(a) * 2.6;
    const arm = add(new THREE.CylinderGeometry(0.09, 0.13, 2.6, 10).rotateZ(Math.PI / 2).translate(1.3, 0, 0), carbon);
    arm.rotation.y = -a;
    add(new THREE.CylinderGeometry(0.2, 0.23, 0.42, 14), red, x, 0.14, z);
    const r = new THREE.Group();
    r.position.set(x, 0.4, z);
    add(new THREE.CircleGeometry(1.35, 30).rotateX(-Math.PI / 2), blur, 0, 0, 0, r);
    add(new THREE.BoxGeometry(2.7, 0.03, 0.15), carbon, 0, 0, 0, r);
    root.add(r);
    rotors.push(r);
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), carbon, x * 0.35, -0.6, z * 0.35);
  }
  const led = add(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ fog: false, color: new THREE.Color(10, 0.5, 0.3) }), 0, 0.2, 1.5);
  return { root, eye: new THREE.Vector3(), update(t) { rotors.forEach((r, i) => (r.rotation.y = t * 55 * (i % 2 ? 1 : -1))); led.visible = t % 0.8 < 0.12; } };
}
