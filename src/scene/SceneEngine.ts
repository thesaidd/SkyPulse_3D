import * as THREE from 'three';
import type { Aircraft, VisualFilter } from '../types';
import type { AudioEngine } from '../audio/AudioEngine';
import { sim, sweepPhase, useStore } from '../state/store';
import { isGrounded } from '../sim/flight';
import { terrainHeight } from '../sim/terrain';
import { createAirfield, createNoFlyZone, type Airfield, type NoFlyZone } from './airfield';
import { AircraftMaterials, type AircraftModel, buildAircraft } from './aircraftModels';
import { CameraRig } from './cameraRig';
import { createCity, createLightField, createSky, createTerrain, roadLights, type LightSpec } from './environment';
import { LabelLayer } from './labels';
import { PostFx } from './postfx';
import { RouteOverlay } from './routeOverlay';
import { ADVISORY_COLOR, ALERT_COLOR, ROLE_COLOR, THEMES, applyThemeUniforms, createSharedUniforms } from './themes';
import { Trail } from './trails';

interface Entry {
  ac: Aircraft;
  model: AircraftModel;
  trail: Trail;
}

/** Yavaş donanımda sırayla uygulanan kalite basamakları. */
const QUALITY = [
  { ratio: 2, bloom: true },
  { ratio: 1.25, bloom: true },
  { ratio: 0.9, bloom: true },
  { ratio: 0.7, bloom: false },
] as const;

const HUD_INTERVAL = 0.14;

export class SceneEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private uniforms = createSharedUniforms();
  private rig: CameraRig;
  private post: PostFx;
  private labels: LabelLayer;
  private overlay: RouteOverlay;
  private materials = new AircraftMaterials();
  private entries: Entry[] = [];
  private airfield: Airfield;
  private nfz: NoFlyZone;
  private hemi = new THREE.HemisphereLight();
  private key = new THREE.DirectionalLight();
  private raf = 0;
  private lastFrame = 0;
  private lastHud = 0;
  private lastSweep = 0;
  private quality = 0;
  private slowTime = 0;
  private warmup = 0;
  private hovered: string | null = null;
  private pointer = { x: -1, y: -1, downX: 0, downY: 0, downAt: 0, inside: false };
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private unsubscribe: () => void;
  private abort = new AbortController();
  private spinAngle = 0;

  private qualityLocked = false;

  constructor(private host: HTMLElement, private audio: AudioEngine) {
    const canvas = document.createElement('canvas');
    const labelCanvas = document.createElement('canvas');
    canvas.className = 'scene-canvas';
    labelCanvas.className = 'label-canvas';
    canvas.setAttribute('aria-label', '3D hava sahası görünümü');
    host.append(canvas, labelCanvas);

    // ?kalite=0..3 basamağı sabitler; yoksa donanıma göre kendisi ayarlanır.
    const q = new URLSearchParams(location.search).get('kalite');
    if (q !== null && /^[0-3]$/.test(q)) {
      this.quality = Number(q);
      this.qualityLocked = true;
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rig = new CameraRig(canvas, reduced);
    this.labels = new LabelLayer(labelCanvas);

    const u = this.uniforms;
    const city = createCity(u);
    this.airfield = createAirfield(u);
    this.nfz = createNoFlyZone(u);
    const lights: LightSpec[] = [
      ...this.airfield.lights,
      ...this.nfz.lights,
      ...roadLights(),
      ...city.beacons.map((pos, i): LightSpec => ({ pos, color: '#ff3838', size: 5.5, mode: 1, rate: 0.45, phase: (i * 0.37) % 1 })),
    ];
    this.overlay = new RouteOverlay(u, sim.fleet.length);
    this.key.position.set(-500, 420, -260);
    this.scene.add(
      createSky(u), createTerrain(u), city.mesh, this.airfield.group, this.nfz.group,
      createLightField(u, lights), this.overlay.group, this.hemi, this.key,
    );
    for (const ac of sim.fleet) {
      const model = buildAircraft(ac.airframe, ac.role, this.materials);
      const trail = new Trail(ac, u);
      this.scene.add(model.root, trail.mesh);
      this.entries.push({ ac, model, trail });
    }

    this.post = new PostFx(this.renderer, this.scene, this.rig.camera);
    this.applyFilter(useStore.getState().filter);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.bindPointer(canvas);

    this.unsubscribe = useStore.subscribe((s, p) => {
      if (s.filter !== p.filter) this.applyFilter(s.filter);
      if (s.camera !== p.camera || s.selectedId !== p.selectedId) {
        const ac = sim.get(s.selectedId);
        this.rig.setMode(s.camera, ac);
        if (s.camera === 'orbit' && p.camera === 'orbit' && ac && s.selectedId !== p.selectedId) this.rig.focusOn(ac);
      }
    });
    const s = useStore.getState();
    this.rig.setMode(s.camera, sim.get(s.selectedId));
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  resetView(): void {
    this.rig.resetView();
  }

  private applyFilter(f: VisualFilter): void {
    const t = THEMES[f];
    applyThemeUniforms(this.uniforms, t);
    this.materials.applyTheme(t);
    this.hemi.color.set(t.hemiSky);
    this.hemi.groundColor.set(t.hemiGround);
    this.hemi.intensity = t.hemi;
    this.key.color.set(t.key);
    this.key.intensity = t.keyIntensity;
    for (const m of [...this.airfield.structures, ...this.nfz.structures]) {
      m.emissive.set(t.thermal ? '#ffffff' : '#000000');
      m.emissiveIntensity = t.thermal ? 0.06 : 0;
    }
    this.post.applyTheme(t);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h, ratio);
    this.post.setBloom(QUALITY[this.quality].bloom);
    this.labels.resize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  private bindPointer(canvas: HTMLCanvasElement): void {
    const { signal } = this.abort;
    const at = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    canvas.addEventListener('pointermove', (e) => Object.assign(this.pointer, at(e), { inside: true }), { signal });
    canvas.addEventListener('pointerleave', () => (this.pointer.inside = false), { signal });
    canvas.addEventListener('pointerdown', (e) => {
      const p = at(e);
      Object.assign(this.pointer, p, { downX: p.x, downY: p.y, downAt: performance.now(), inside: true });
    }, { signal });
    canvas.addEventListener('pointerup', (e) => {
      const p = at(e);
      const moved = Math.hypot(p.x - this.pointer.downX, p.y - this.pointer.downY);
      if (e.button !== 0 || moved > 6 || performance.now() - this.pointer.downAt > 600) return;
      const s = useStore.getState();
      if (s.placing) {
        const g = this.groundAt(p.x, p.y);
        if (g) s.placeWaypoint(g.x, g.z);
        return;
      }
      const id = this.labels.pick(p.x, p.y);
      if (id) s.select(id);
      else if (s.camera === 'orbit') s.select(null);
    }, { signal });
  }

  /** Ekran noktasının arazi üzerindeki karşılığı (ışın yürütme). */
  private groundAt(x: number, y: number): { x: number; z: number } | null {
    const ndc = new THREE.Vector2((x / this.host.clientWidth) * 2 - 1, -(y / this.host.clientHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const { origin: o, direction: d } = this.raycaster.ray;
    let prev = 0;
    for (let t = 2; t < 3600; t += 2 + t * 0.012) {
      if (o.y + d.y * t < Math.max(0, terrainHeight(o.x + d.x * t, o.z + d.z * t))) {
        const m = (prev + t) / 2;
        return { x: o.x + d.x * m, z: o.z + d.z * m };
      }
      prev = t;
    }
    return null;
  }

  private colorOf = (ac: Aircraft): string =>
    ac.emergency || ac.alert === 'resolution' ? ALERT_COLOR : ac.alert === 'advisory' ? ADVISORY_COLOR : ROLE_COLOR[ac.role];

  private adaptQuality(dt: number): void {
    // İlk saniyelerdeki gölgelendirici derlemesi ölçüme girmesin.
    this.warmup += dt;
    if (this.qualityLocked || this.warmup < 2.5 || this.quality >= QUALITY.length - 1) return;
    this.slowTime = Math.max(0, this.slowTime + (dt > 1 / 32 ? dt : -dt * 1.5));
    if (this.slowTime > 1.6) {
      this.slowTime = 0;
      this.warmup = 1.5;
      this.quality++;
      this.resize();
    }
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.lastFrame) / 1000;
    const dt = Math.min(Math.max(raw, 0), 0.1);
    this.lastFrame = now;
    if (raw < 0.5) this.adaptQuality(raw);

    const s = useStore.getState();
    const rate = s.paused ? 0 : s.speed;
    if (rate > 0) sim.advance(dt * rate);

    const u = this.uniforms;
    u.uTime.value = now / 1000;
    const sweep = sweepPhase(now);
    u.uSweep.value = sweep;
    if (sweep < this.lastSweep) this.audio.ping();
    this.lastSweep = sweep;
    const critical = sim.criticalAlert;
    if (critical && !s.paused) this.audio.alert(1 - Math.min(1, critical.distance / 160));

    const sel = sim.get(s.selectedId);
    const selEntry = this.entries.find((e) => e.ac === sel);
    this.rig.settle();
    this.rig.update(dt, sel, selEntry?.model.eye ?? null, rate || 1);
    const cam = this.rig.camera;
    u.uPixel.value = (this.renderer.domElement.height * 0.5) / Math.tan((cam.fov * Math.PI) / 360);
    const hideOwn = this.rig.insideCockpit;

    this.spinAngle += dt * (s.paused ? 0 : 34);
    for (const [i, e] of this.entries.entries()) {
      const { ac, model, trail } = e;
      const { root } = model;
      root.position.set(ac.pos.x, ac.pos.y + (isGrounded(ac) || ac.pos.y < 10 ? model.gear : 0), ac.pos.z);
      root.rotation.set(ac.pitch, -ac.heading, -ac.roll);
      const own = hideOwn && ac === sel;
      root.visible = !own;
      trail.mesh.visible = !own;
      if (ac.phase !== 'service') model.spin(this.spinAngle);
      model.setStrobe((now / 1000 + i * 0.17) % 1.2 < 0.09);
      trail.setStyle(ac === sel, ac.emergency || ac.alert === 'resolution' ? ALERT_COLOR : null);
      trail.update(ac, sim.time);
    }

    const deviating = sim.fleet.some((a) => a.deviating);
    this.nfz.heat.value += ((deviating ? 1 : 0) - this.nfz.heat.value) * Math.min(1, dt * 2);
    this.airfield.update(now / 1000);
    this.overlay.update(sim.fleet, this.colorOf, sel, sim.missions, s.camera !== 'orbit', now / 1000);
    this.overlay.setCursor(
      s.placing && this.pointer.inside ? this.groundAt(this.pointer.x, this.pointer.y) : null, s.placeAlt, now / 1000,
    );

    this.post.render(now / 1000, dt);

    this.hovered = this.pointer.inside && !s.placing ? this.labels.pick(this.pointer.x, this.pointer.y) : null;
    this.renderer.domElement.style.cursor = s.placing ? 'crosshair' : this.hovered ? 'pointer' : s.camera === 'orbit' ? 'grab' : 'default';
    this.labels.draw(sim.fleet, sim.missions, s.selectedId, this.hovered, s.camera === 'orbit' ? null : s.selectedId, cam, now);

    if (now / 1000 - this.lastHud > HUD_INTERVAL) {
      this.lastHud = now / 1000;
      s.bump();
    }
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.unsubscribe();
    this.resizeObserver.disconnect();
    this.rig.dispose();
    this.post.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      }
    });
    this.renderer.dispose();
    this.host.replaceChildren();
  }
}
