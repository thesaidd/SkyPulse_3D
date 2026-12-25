import type { Aircraft, Airframe, Role, Waypoint } from '../types';
import { AIRFIELD } from './config';
import type { Rng } from './math';
import { FIXES, pushOutOfNfz, steerAroundNfz } from './navigation';
import { terrainHeight } from './terrain';

interface FleetSpec {
  id: string;
  model: string;
  role: Role;
  airframe: Airframe;
  speed: number;
  alt: number;
  fuel: number;
}

const SPECS: readonly FleetSpec[] = [
  { id: 'DVR-01', model: 'Bozkır M', role: 'patrol', airframe: 'male', speed: 18, alt: 134, fuel: 88 },
  { id: 'DVR-02', model: 'Bozkır M', role: 'patrol', airframe: 'male', speed: 18, alt: 150, fuel: 64 },
  { id: 'DVR-03', model: 'Bozkır M', role: 'patrol', airframe: 'male', speed: 19, alt: 166, fuel: 33 },
  { id: 'DVR-04', model: 'Turna H', role: 'patrol', airframe: 'heli', speed: 14, alt: 122, fuel: 71 },
  { id: 'DVR-05', model: 'Turna H', role: 'patrol', airframe: 'heli', speed: 14, alt: 140, fuel: 95 },
  { id: 'KRG-11', model: 'Kervan 40', role: 'cargo', airframe: 'airlifter', speed: 21, alt: 178, fuel: 76 },
  { id: 'KRG-12', model: 'Kervan 40', role: 'cargo', airframe: 'airlifter', speed: 21, alt: 196, fuel: 92 },
  { id: 'KRG-13', model: 'Kervan 40', role: 'cargo', airframe: 'airlifter', speed: 20, alt: 187, fuel: 25 },
  { id: 'KRG-21', model: 'Arı 6', role: 'cargo', airframe: 'quad', speed: 13, alt: 118, fuel: 58 },
  { id: 'KRG-22', model: 'Arı 6', role: 'cargo', airframe: 'quad', speed: 13, alt: 146, fuel: 82 },
  { id: 'KSF-31', model: 'Yarasa D', role: 'recon', airframe: 'delta', speed: 24, alt: 212, fuel: 90 },
  { id: 'KSF-32', model: 'Yarasa D', role: 'recon', airframe: 'delta', speed: 24, alt: 240, fuel: 47 },
  { id: 'KSF-33', model: 'Yarasa D', role: 'recon', airframe: 'delta', speed: 23, alt: 226, fuel: 68 },
  { id: 'KSF-41', model: 'Arı 6 Göz', role: 'recon', airframe: 'quad', speed: 14, alt: 158, fuel: 52 },
];

export const PAD_COUNT = SPECS.filter((s) => s.airframe === 'quad' || s.airframe === 'heli').length;
export const STAND_COUNT = SPECS.length - PAD_COUNT;

export const standPosition = (i: number) => ({ x: AIRFIELD.standX - i * AIRFIELD.standSpacing, z: AIRFIELD.standZ });
export const padPosition = (i: number) => ({ x: AIRFIELD.padX + i * AIRFIELD.padSpacing, z: AIRFIELD.padZ });

let nextWaypointId = 1;
export const makeWaypointId = () => nextWaypointId++;

export function randomFix(rnd: Rng, notNear: { x: number; z: number }, recent: readonly string[]): Waypoint {
  const pool = FIXES.filter((f) => !recent.includes(f.name) && Math.hypot(f.x - notNear.x, f.z - notNear.z) > 320);
  const fix = pool[Math.floor(rnd() * pool.length)];
  const p = pushOutOfNfz(fix.x, fix.z);
  return { id: makeWaypointId(), name: fix.name, x: p.x, z: p.z, source: 'route' };
}

/** Rotayı en az `count` noktaya tamamlar. */
export function extendRoute(ac: Aircraft, rnd: Rng, count = 4): void {
  while (ac.waypoints.length < count) {
    ac.waypoints.push(randomFix(rnd, ac.waypoints.at(-1) ?? ac.pos, ac.waypoints.slice(-3).map((w) => w.name)));
  }
}

export function createFleet(rnd: Rng): Aircraft[] {
  let pads = 0;
  let stands = 0;
  const placed: Aircraft[] = [];
  for (const [i, s] of SPECS.entries()) {
    const rotor = s.airframe === 'quad' || s.airframe === 'heli';
    // Aynı katmandaki araçlar çembere dağıtılır ki açılışta yakın trafik oluşmasın.
    const a = (((i * 5) % SPECS.length) / SPECS.length) * Math.PI * 2 + 0.35;
    const r = 420 + rnd() * 330;
    const p = pushOutOfNfz(40 + Math.cos(a) * r, -60 + Math.sin(a) * r);
    const ac: Aircraft = {
      id: s.id,
      model: s.model,
      role: s.role,
      airframe: s.airframe,
      rotor,
      electric: s.airframe === 'quad' || s.airframe === 'delta',
      pos: { x: p.x, y: Math.max(s.alt, terrainHeight(p.x, p.z) + 60), z: p.z },
      vel: { x: 0, y: 0, z: 0 },
      heading: 0,
      pitch: 0,
      roll: 0,
      airspeed: s.speed,
      verticalSpeed: 0,
      turnRate: 0,
      cruiseSpeed: s.speed,
      layerAlt: s.alt,
      fuel: s.fuel,
      burnRate: 0.055 + rnd() * 0.03,
      phase: 'enroute',
      phaseTime: 0,
      waypoints: [],
      stand: rotor ? pads++ : stands++,
      deviating: false,
      avoidSide: 0,
      alert: 'none',
      raSense: 0,
      raTurn: 0,
      raHold: false,
      drillSpeed: null,
      floorAlt: 0,
      floorCheckedAt: Infinity,
      emergency: null,
      missionId: null,
      squawk: String(2000 + Math.floor(rnd() * 8) * 100 + Math.floor(rnd() * 8) * 10 + Math.floor(rnd() * 8)),
    };
    extendRoute(ac, rnd);
    const w = ac.waypoints[0];
    ac.heading = steerAroundNfz(ac.pos, w.x, w.z, 0).course;
    placed.push(ac);
  }

  // Açılışta üs canlı görünsün: biri kalkışa hazır, biri pistte iniş hattında.
  const departing = placed.find((p) => p.id === 'KRG-12')!;
  const st = standPosition(departing.stand);
  Object.assign(departing.pos, { x: st.x, y: AIRFIELD.y, z: st.z });
  departing.heading = Math.PI;
  departing.airspeed = 0;
  departing.phase = 'taxiOut';
  const rotorOut = placed.find((p) => p.id === 'KRG-22')!;
  const pad = padPosition(rotorOut.stand);
  Object.assign(rotorOut.pos, { x: pad.x, y: AIRFIELD.y, z: pad.z });
  rotorOut.airspeed = 0;
  rotorOut.phase = 'padClimb';
  return placed;
}
