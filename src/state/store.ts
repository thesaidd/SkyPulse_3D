import { create } from 'zustand';
import type { CameraMode, SimSpeed, VisualFilter } from '../types';
import { Simulation } from '../sim/simulation';

/** Uygulama boyunca tek simülasyon örneği; HUD onu `tick` ile yeniden okur. */
export const sim = new Simulation(7);

export type SoundChannel = 'ping' | 'alert' | 'wind';
export type MobilePanel = 'none' | 'fleet' | 'telemetry' | 'log' | 'controls';

interface UiState {
  tick: number;
  selectedId: string | null;
  camera: CameraMode;
  speed: SimSpeed;
  paused: boolean;
  filter: VisualFilter;
  placing: boolean;
  placeAlt: number;
  soundOn: boolean;
  volume: number;
  channels: Record<SoundChannel, boolean>;
  mobilePanel: MobilePanel;
  webglError: string | null;

  bump(): void;
  select(id: string | null): void;
  setCamera(mode: CameraMode): void;
  setSpeed(speed: SimSpeed): void;
  togglePause(): void;
  setFilter(filter: VisualFilter): void;
  setPlacing(on: boolean): void;
  setPlaceAlt(alt: number): void;
  placeWaypoint(x: number, z: number): void;
  setWind(speed: number, from: number): void;
  toggleSound(): void;
  setVolume(v: number): void;
  toggleChannel(c: SoundChannel): void;
  setMobilePanel(p: MobilePanel): void;
  setWebglError(msg: string): void;
}

export const useStore = create<UiState>((set, get) => ({
  tick: 0,
  selectedId: null,
  camera: 'orbit',
  speed: 1,
  paused: false,
  filter: 'night',
  placing: false,
  placeAlt: 150,
  soundOn: false,
  volume: 0.6,
  channels: { ping: true, alert: true, wind: true },
  mobilePanel: 'none',
  webglError: null,

  bump: () => set((s) => ({ tick: s.tick + 1 })),
  select: (id) =>
    set((s) => ({
      selectedId: id,
      placing: id === s.selectedId ? s.placing : false,
      camera: id ? s.camera : 'orbit',
      placeAlt: id && id !== s.selectedId ? Math.round(sim.get(id)?.layerAlt ?? 150) : s.placeAlt,
    })),
  setCamera: (camera) => {
    // Takip ve kokpit bir araca bağlıdır; seçim yoksa havadaki ilk araç kilitlenir.
    if (camera !== 'orbit' && !get().selectedId) {
      const ac = sim.fleet.find((a) => a.phase === 'enroute') ?? sim.fleet[0];
      get().select(ac.id);
    }
    set({ camera });
  },
  setSpeed: (speed) => set({ speed, paused: false }),
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setFilter: (filter) => set({ filter }),
  setPlacing: (placing) => set((s) => ({ placing: placing && !!s.selectedId, mobilePanel: placing ? 'none' : s.mobilePanel })),
  setPlaceAlt: (placeAlt) => set({ placeAlt }),
  placeWaypoint: (x, z) => {
    const { selectedId, placeAlt } = get();
    if (selectedId) sim.assignWaypoint(selectedId, x, z, placeAlt);
    set((s) => ({ placing: false, tick: s.tick + 1 }));
  },
  setWind: (speed, from) => {
    sim.wind = { speed, from };
    get().bump();
  },
  toggleSound: () => set((s) => ({ soundOn: !s.soundOn })),
  setVolume: (volume) => set({ volume }),
  toggleChannel: (c) => set((s) => ({ channels: { ...s.channels, [c]: !s.channels[c] } })),
  setMobilePanel: (p) => set((s) => ({ mobilePanel: s.mobilePanel === p ? 'none' : p })),
  setWebglError: (webglError) => set({ webglError }),
}));

/** Simülasyonun canlı verisini okuyan bileşenler için yeniden çizim aboneliği. */
export const useSimTick = () => useStore((s) => s.tick);

/** Radar anteninin ortak dönüş saati (3B dalga, PPI ekranı ve ses aynı fazda). */
export const SWEEP_PERIOD = 4;
export const sweepPhase = (now = performance.now()) => (now / 1000 / SWEEP_PERIOD) % 1;
