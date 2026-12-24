import * as THREE from 'three';
import type { Airframe, Role } from '../types';
import { ROLE_COLOR, type Theme } from './themes';

/** Tüm araçların paylaştığı gövde malzemeleri. */
export class AircraftMaterials {
  hull = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide });
  dark = new THREE.MeshStandardMaterial({ color: '#18222a', roughness: 0.5, metalness: 0.4 });
  glass = new THREE.MeshStandardMaterial({ color: '#0b1a22', roughness: 0.08, metalness: 0.9, emissive: '#2a6a80', emissiveIntensity: 0.5 });
  engine = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.75, 0.3) });
  disc = new THREE.MeshBasicMaterial({
    color: '#9fd4e6', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  accent: Record<Role, THREE.MeshStandardMaterial>;

  constructor() {
    const mk = (r: Role) =>
      new THREE.MeshStandardMaterial({ color: ROLE_COLOR[r], emissive: ROLE_COLOR[r], emissiveIntensity: 0.22, roughness: 0.5 });
    this.accent = { patrol: mk('patrol'), cargo: mk('cargo'), recon: mk('recon') };
  }

  applyTheme(t: Theme): void {
    this.hull.color.set(t.hull);
    this.hull.emissive.set(t.thermal ? '#ffffff' : t.hull);
    this.hull.emissiveIntensity = t.hullGlow;
    this.dark.emissive.set(t.thermal ? '#777777' : '#000000');
    this.engine.color.setRGB(...((t.thermal ? [2.4, 2.4, 2.4] : [1.6, 0.75, 0.3]) as [number, number, number]));
    for (const r of Object.keys(this.accent) as Role[]) {
      this.accent[r].color.set(t.thermal ? '#ffffff' : ROLE_COLOR[r]);
      this.accent[r].emissive.set(t.thermal ? '#ffffff' : ROLE_COLOR[r]);
    }
  }
}

export interface AircraftModel {
  root: THREE.Group;
  /** Gövde merkezine göre kokpit kamerası konumu. */
  eye: THREE.Vector3;
  /** Yerde tekerlek/kızak temas yüksekliği. */
  gear: number;
  spin(angle: number): void;
  setStrobe(on: boolean): void;
}

type V2 = [number, number];

/** Üstten görünüş çokgeninden ince plaka (x: sağ, y: ileri). */
function plate(points: V2[], thickness: number): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: true, bevelSize: thickness * 0.4, bevelThickness: thickness * 0.4, bevelSegments: 1 });
  g.translate(0, 0, -thickness / 2);
  return g.rotateX(-Math.PI / 2);
}

const mirrored = (half: V2[]): V2[] => [...half, ...half.map(([x, y]) => [-x, y] as V2).reverse()];

/** Burnu -z yönünde döner gövde. */
function fuselage(profile: Array<[number, number]>, sx = 1, sy = 1): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([z, r]) => new THREE.Vector2(r, -z)), 18);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, 1);
  g.computeVertexNormals();
  return g;
}

export function buildAircraft(frame: Airframe, role: Role, m: AircraftMaterials): AircraftModel {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, mat);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const spinners: Array<{ o: THREE.Object3D; axis: 'y' | 'z'; k: number }> = [];
  const strobes: THREE.Mesh[] = [];
  const navLights = (span: number, y: number, z: number, tail: number) => {
    const g = new THREE.SphereGeometry(0.26, 8, 6);
    add(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.15) }), -span, y, z);
    add(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 3, 0.5) }), span, y, z);
    const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5) });
    strobes.push(add(new THREE.SphereGeometry(0.34, 8, 6), white, 0, y + 0.5, tail));
  };
  const propeller = (r: number, x: number, y: number, z: number, blades = 3) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    for (let i = 0; i < blades; i++) {
      const b = add(new THREE.BoxGeometry(0.28, r, 0.08).translate(0, r / 2, 0), m.dark, 0, 0, 0, p);
      b.rotation.z = (i / blades) * Math.PI * 2;
    }
    add(new THREE.CircleGeometry(r, 28), m.disc, 0, 0, 0, p);
    root.add(p);
    spinners.push({ o: p, axis: 'z', k: 1 });
  };
  const rotor = (r: number, x: number, y: number, z: number, k: number, blades: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    for (let i = 0; i < blades; i++) {
      const b = add(new THREE.BoxGeometry(r, 0.08, r * 0.09).translate(r / 2, 0, 0), m.dark, 0, 0, 0, p);
      b.rotation.y = (i / blades) * Math.PI * 2;
    }
    const d = add(new THREE.CircleGeometry(r, 32), m.disc, 0, 0.02, 0, p);
    d.rotation.x = -Math.PI / 2;
    root.add(p);
    spinners.push({ o: p, axis: 'y', k });
  };

  let eye = new THREE.Vector3(0, 0.4, -5);
  let gear = 1.6;

  switch (frame) {
    case 'male': {
      add(fuselage([[-6.6, 0], [-6.2, 0.55], [-5, 0.95], [-3, 0.85], [0, 0.68], [4, 0.55], [5.6, 0.4], [5.8, 0]]), m.hull);
      add(plate(mirrored([[0, 1.1], [10.6, 0.35], [10.8, -0.35], [0, -0.75]]), 0.18), m.hull, 0, 0.35, -0.2);
      add(plate(mirrored([[7.6, 0.6], [10.7, 0.38], [10.8, -0.3], [7.6, -0.48]]).slice(0, 4), 0.21), m.accent[role], 0, 0.36, -0.2);
      add(plate([[-7.6, 0.6], [-10.7, 0.38], [-10.8, -0.3], [-7.6, -0.48]], 0.21), m.accent[role], 0, 0.36, -0.2);
      for (const s of [-1, 1]) {
        const v = add(plate([[0, 0.7], [3.4, -0.4], [3.4, -1.2], [0, -0.8]], 0.12), m.hull, 0, 0.2, 4.8);
        v.rotation.z = s > 0 ? 0.65 : Math.PI - 0.65;
      }
      add(new THREE.SphereGeometry(0.55, 14, 10), m.glass, 0, -0.85, -4.6);
      add(new THREE.CylinderGeometry(0.34, 0.2, 0.5, 12).rotateX(Math.PI / 2), m.engine, 0, 0.1, 5.7);
      propeller(1.7, 0, 0, 6.05);
      navLights(10.8, 0.4, -0.2, 4.4);
      for (const x of [-4, 4]) add(new THREE.CylinderGeometry(0.14, 0.14, 2, 8).rotateX(Math.PI / 2), m.dark, x, -0.2, -0.3);
      eye = new THREE.Vector3(0, 0.2, -7.2);
      gear = 1.5;
      break;
    }
    case 'airlifter': {
      add(fuselage([[-8.2, 0], [-7.9, 0.7], [-6.6, 1.6], [-4.5, 2], [2, 2], [5.5, 1.3], [8.6, 0.35], [8.8, 0]], 1, 1.05), m.hull);
      add(plate(mirrored([[0, 1.8], [12, 0.2], [12.4, -0.7], [0, -1.5]]), 0.28), m.hull, 0, 1.75, -0.6);
      add(plate(mirrored([[0, 0.9], [4.4, -0.2], [4.4, -0.9], [0, -0.9]]), 0.2), m.hull, 0, 4.7, 7.9);
      const fin = add(plate([[0, 2], [4.2, -0.4], [4.2, -1.5], [0, -1.6]], 0.22), m.accent[role], 0, 0.7, 7.2);
      fin.rotation.z = Math.PI / 2;
      add(new THREE.TorusGeometry(2.06, 0.12, 8, 32), m.accent[role], 0, 0, 1.2);
      add(new THREE.BoxGeometry(2.3, 0.7, 1.1), m.glass, 0, 1.05, -6.75);
      for (const x of [-4.6, 4.6]) {
        add(new THREE.CylinderGeometry(0.62, 0.45, 3.6, 14).rotateX(Math.PI / 2), m.dark, x, 1.35, -1.4);
        add(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12).rotateX(Math.PI / 2), m.engine, x, 1.35, 0.45);
        propeller(2, x, 1.35, -3.3, 4);
      }
      for (const x of [-1.7, 1.7]) add(new THREE.BoxGeometry(0.7, 0.9, 2.6), m.dark, x, -1.8, 0.5);
      navLights(12.4, 1.8, -0.3, 8.4);
      eye = new THREE.Vector3(0, 1.2, -9.2);
      gear = 2.3;
      break;
    }
    case 'delta': {
      add(plate(mirrored([[0, 5.4], [1, 3.6], [8.6, -3.2], [8.2, -4.4], [4.6, -2.4], [2.4, -4], [0, -2.8]]), 0.35), m.hull);
      add(fuselage([[-5, 0], [-4.2, 0.6], [-1.5, 1.05], [1.5, 0.9], [3.2, 0.5], [3.3, 0]], 1.15, 0.72), m.hull, 0, 0.2, 0);
      for (const s of [-1, 1]) add(plate([[s * 5.8, -0.5], [s * 8.5, -3], [s * 8.2, -4.2], [s * 5.8, -2.9]], 0.4), m.accent[role]);
      add(new THREE.BoxGeometry(1.4, 0.35, 1.6), m.glass, 0, 0.82, -2.1);
      add(new THREE.BoxGeometry(1.3, 0.3, 0.3), m.engine, 0, 0.2, 3.3);
      navLights(8.4, 0.1, 3.4, 2.4);
      eye = new THREE.Vector3(0, 0.5, -6);
      gear = 1;
      break;
    }
    case 'heli': {
      add(fuselage([[-4.4, 0], [-3.9, 0.9], [-2.2, 1.5], [0.6, 1.45], [2.4, 0.8], [8, 0.28], [8.2, 0]], 1, 1.08), m.hull);
      add(new THREE.SphereGeometry(1.32, 18, 12), m.glass, 0, 0.25, -2.6);
      add(new THREE.BoxGeometry(1.5, 0.8, 3), m.dark, 0, 1.6, 0);
      add(new THREE.TorusGeometry(1.46, 0.12, 8, 28), m.accent[role], 0, 0, 0.7);
      const fin = add(plate([[0, 1], [2.4, -0.6], [2.4, -1.3], [0, -0.7]], 0.14), m.accent[role], 0, 0.1, 7.6);
      fin.rotation.z = Math.PI / 2;
      add(new THREE.BoxGeometry(3.2, 0.12, 0.8), m.hull, 0, 0.2, 6);
      add(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 8), m.dark, 0, 2.2, 0);
      rotor(6.6, 0, 2.7, 0, 0.55, 4);
      for (const x of [-1.3, 1.3]) {
        add(new THREE.CylinderGeometry(0.1, 0.1, 5.4, 8).rotateX(Math.PI / 2), m.dark, x, -2.1, -0.4);
        for (const z of [-1.6, 1]) add(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 6), m.dark, x * 0.9, -1.6, z);
      }
      add(new THREE.BoxGeometry(0.5, 0.3, 0.3), m.engine, 0, 1.6, 1.6);
      navLights(1.7, 0, 0.6, 7.8);
      eye = new THREE.Vector3(0, 0.1, -4.8);
      gear = 2.2;
      break;
    }
    case 'quad': {
      add(new THREE.SphereGeometry(1.5, 18, 12).scale(1, 0.5, 1.35), m.hull);
      add(new THREE.TorusGeometry(1.42, 0.12, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 1.35), m.accent[role]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const x = Math.sin(a) * 4.1;
        const z = Math.cos(a) * 4.1;
        const arm = add(new THREE.CylinderGeometry(0.15, 0.2, 4.1, 8).rotateZ(Math.PI / 2).translate(2.05, 0, 0), m.dark);
        arm.rotation.y = a - Math.PI / 2;
        add(new THREE.CylinderGeometry(0.34, 0.34, 0.7, 10), m.dark, x, 0.2, z);
        rotor(1.75, x, 0.65, z, i % 2 ? 1 : -1, 2);
      }
      if (role === 'cargo') {
        add(new THREE.BoxGeometry(1.7, 1.2, 2.1), m.accent.cargo, 0, -1.35, 0);
      } else {
        add(new THREE.SphereGeometry(0.62, 14, 10), m.glass, 0, -0.95, -0.7);
      }
      for (const x of [-1.5, 1.5]) add(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6).rotateX(Math.PI / 2), m.dark, x, -2, 0);
      navLights(4.3, 0.1, 0, 2.2);
      eye = new THREE.Vector3(0, -0.4, -3);
      gear = 2.1;
      break;
    }
  }

  return {
    root,
    eye,
    gear,
    spin(angle) {
      for (const s of spinners) s.o.rotation[s.axis] = angle * s.k;
    },
    setStrobe(on) {
      for (const s of strobes) s.visible = on;
    },
  };
}
