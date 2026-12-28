import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Aircraft, CameraMode } from '../types';
import { damp, wrapPi } from '../sim/math';
import { terrainHeight } from '../sim/terrain';

const HOME_TARGET = new THREE.Vector3(60, 45, 178);
const HOME_POS = new THREE.Vector3(-850, 185, 600);
const INTRO_POS = new THREE.Vector3(-1650, 760, 1250);
const BLEND = 1.3;
const FOCUS_DISTANCE = 340;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Yörünge, takip ve kokpit kameraları; modlar arasında yumuşak geçiş. */
export class CameraRig {
  camera = new THREE.PerspectiveCamera(50, 1, 1.2, 7000);
  controls: OrbitControls;
  private mode: CameraMode = 'orbit';
  private targetId: string | null = null;
  private blend = 1;
  private fromPos = new THREE.Vector3();
  private fromQuat = new THREE.Quaternion();
  private fromFov = 50;
  private chaseHeading = 0;
  private intro = 0;
  private idle = true;
  private focus: THREE.Vector3 | null = null;
  private pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 50 };
  private helper = new THREE.PerspectiveCamera();
  private tmp = new THREE.Vector3();
  private shakeTime = 0;

  constructor(dom: HTMLElement, private reducedMotion: boolean) {
    this.camera.position.copy(reducedMotion ? HOME_POS : INTRO_POS);
    this.camera.lookAt(HOME_TARGET);
    this.controls = new OrbitControls(this.camera, dom);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.07, minDistance: 40, maxDistance: 2100,
      maxPolarAngle: Math.PI / 2 - 0.04, zoomSpeed: 0.9, rotateSpeed: 0.55, autoRotateSpeed: 0.22,
    });
    this.controls.target.copy(HOME_TARGET);
    this.controls.addEventListener('start', () => {
      this.idle = false;
      this.intro = 1;
      this.focus = null;
    });
    if (reducedMotion) this.intro = 1;
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  /** Kokpit görünümüne tam geçildi mi (kendi gövdesi gizlenebilir)? */
  get insideCockpit(): boolean {
    return this.mode === 'fpv' && this.blend > 0.72;
  }

  setMode(mode: CameraMode, ac: Aircraft | undefined): void {
    const id = mode === 'orbit' ? null : (ac?.id ?? null);
    if (mode === this.mode && id === this.targetId) return;
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.fromFov = this.camera.fov;
    this.blend = this.reducedMotion ? 1 : 0;
    const leaving = this.mode !== 'orbit' && mode === 'orbit';
    this.mode = mode;
    this.targetId = id;
    this.intro = 1;
    this.idle = false;
    if (ac) this.chaseHeading = ac.heading;
    if (leaving) {
      // Son bakılan aracın çevresinde yörüngeye dön.
      const look = this.tmp.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.controls.target.copy(this.fromPos).addScaledVector(look, 180);
      this.controls.target.y = Math.max(20, this.controls.target.y);
      this.camera.position.addScaledVector(look, -160).y += 110;
      this.camera.up.set(0, 1, 0);
    }
    this.controls.enabled = mode === 'orbit';
  }

  /** Yörünge modunda bakış merkezini araca kaydırır. */
  focusOn(ac: Aircraft): void {
    if (this.mode !== 'orbit') return;
    this.idle = false;
    this.intro = 1;
    this.focus = new THREE.Vector3(ac.pos.x, ac.pos.y, ac.pos.z);
  }

  resetView(): void {
    if (this.mode !== 'orbit') return;
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.blend = this.reducedMotion ? 1 : 0;
    this.camera.position.copy(HOME_POS);
    this.controls.target.copy(HOME_TARGET);
    this.focus = null;
  }

  update(dt: number, ac: Aircraft | undefined, eye: THREE.Vector3 | null, simRate: number): void {
    const { pose } = this;
    if (this.mode === 'orbit' || !ac || !eye) {
      if (this.intro < 1) {
        this.intro = Math.min(1, this.intro + dt / 4.2);
        const e = 1 - (1 - this.intro) ** 3;
        this.camera.position.lerpVectors(INTRO_POS, HOME_POS, e);
      }
      if (this.focus) {
        const k = this.reducedMotion ? 1 : damp(4, dt);
        this.tmp.copy(this.focus).sub(this.controls.target).multiplyScalar(k);
        this.controls.target.add(this.tmp);
        this.camera.position.add(this.tmp);
        // Uzaktan seçildiyse araca yaklaş.
        const gap = this.camera.position.distanceTo(this.controls.target);
        if (gap > FOCUS_DISTANCE) {
          this.camera.position.lerp(this.controls.target, (1 - FOCUS_DISTANCE / gap) * k);
        }
        if (this.controls.target.distanceTo(this.focus) < 1.5) this.focus = null;
      }
      this.controls.autoRotate = this.idle && this.intro >= 1 && !this.reducedMotion;
      if (this.mode === 'orbit') this.controls.update(dt);
      const floor = Math.max(0, terrainHeight(this.camera.position.x, this.camera.position.z)) + 9;
      if (this.camera.position.y < floor) this.camera.position.y = floor;
      this.camera.lookAt(this.controls.target);
      pose.pos.copy(this.camera.position);
      pose.quat.copy(this.camera.quaternion);
      pose.fov = 50;
    } else if (this.mode === 'chase') {
      this.chaseHeading = wrapPi(this.chaseHeading + wrapPi(ac.heading - this.chaseHeading) * damp(1.8 * Math.max(1, simRate), dt));
      const h = this.chaseHeading;
      const back = ac.rotor ? 30 : 40;
      pose.pos.set(ac.pos.x - Math.sin(h) * back, ac.pos.y + back * 0.3, ac.pos.z + Math.cos(h) * back);
      pose.pos.y = Math.max(pose.pos.y, terrainHeight(pose.pos.x, pose.pos.z) + 4);
      this.helper.position.copy(pose.pos);
      this.helper.lookAt(ac.pos.x + Math.sin(h) * 26, ac.pos.y + 1.5, ac.pos.z - Math.cos(h) * 26);
      pose.quat.copy(this.helper.quaternion);
      pose.fov = 56;
    } else {
      this.shakeTime += dt * simRate;
      const shake = this.reducedMotion || ac.airspeed < 1 ? 0 : 0.0022;
      const e = this.helper.rotation;
      e.order = 'YXZ';
      // Kamera ufkun biraz altına bakar ki şehir kadrajda kalsın.
      e.set(
        ac.pitch * 0.75 - 0.13 + Math.sin(this.shakeTime * 23) * shake,
        -ac.heading,
        -ac.roll * 0.8 + Math.sin(this.shakeTime * 17 + 1) * shake,
      );
      pose.quat.setFromEuler(e);
      const body = new THREE.Euler(ac.pitch, -ac.heading, -ac.roll, 'YXZ');
      pose.pos.copy(eye).applyEuler(body);
      pose.pos.x += ac.pos.x;
      pose.pos.y += ac.pos.y + 1.4;
      pose.pos.z += ac.pos.z;
      pose.fov = 74;
    }

    let { fov } = pose;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / BLEND);
      const e = ease(this.blend);
      if (this.mode !== 'orbit' || this.blend < 1) {
        this.camera.position.lerpVectors(this.fromPos, pose.pos, e);
        this.camera.quaternion.slerpQuaternions(this.fromQuat, pose.quat, e);
      }
      fov = this.fromFov + (pose.fov - this.fromFov) * e;
    } else {
      this.camera.position.copy(pose.pos);
      this.camera.quaternion.copy(pose.quat);
    }
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  /** Bir sonraki yörünge güncellemesi karışım pozundan değil gerçek pozdan başlasın. */
  settle(): void {
    if (this.mode === 'orbit' && this.blend < 1) {
      this.camera.position.copy(this.pose.pos);
      this.camera.quaternion.copy(this.pose.quat);
    }
  }

  dispose(): void {
    this.controls.dispose();
  }
}
