import type {
  Aircraft,
  EmergencyKind,
  LogEntry,
  LogLevel,
  Mission,
  Phase,
  ProximityAlert,
  Waypoint,
  Wind,
} from '../types';
import { AIRFIELD, ALT_RANGE, FUEL, METERS_PER_UNIT, NFZ, TCAS, WORLD_HALF } from './config';
import { createFleet, extendRoute, makeWaypointId } from './fleet';
import { type FlightContext, isGrounded, setPhase, stepAircraft } from './flight';
import { type Rng, clamp, mulberry32 } from './math';
import { EMERGENCY_SQUAWK, EMERGENCY_TEXT, pickMission } from './missions';
import { nfzDistance, pushOutOfNfz, segmentHitsNfz, windVector } from './navigation';
import { Tcas, tcasActive } from './tcas';

const MAX_LOG = 90;
const SUBSTEP = 1 / 30;

export class Simulation {
  time = 0;
  fleet: Aircraft[];
  log: LogEntry[] = [];
  missions: Mission[] = [];
  alerts: ProximityAlert[] = [];
  wind: Wind = { speed: 14, from: 300 };
  /** Yasak bölge ihlali sayısı; sağlıklı bir simülasyonda sıfır kalır. */
  nfzBreaches = 0;

  private rnd: Rng;
  private tcas = new Tcas();
  private ctx: FlightContext;
  private runwayOwner: string | null = null;
  private runwayQueue = new Map<string, { since: number; last: number }>();
  private nextLog = 1;
  private nextMission = 1;
  private nextUserPoint = 1;
  private inside = new Set<string>();

  constructor(seed = 7) {
    this.rnd = mulberry32(seed);
    this.fleet = createFleet(this.rnd);
    this.ctx = {
      wind: { x: 0, z: 0 },
      requestRunway: (ac) => this.requestRunway(ac),
      releaseRunway: (ac) => {
        if (this.runwayOwner === ac.id) this.runwayOwner = null;
      },
      holdIndex: (ac) => this.fleet.filter((f) => f.phase === 'hold' && f.id < ac.id).length,
      taxiBlocked: (ac) =>
        this.fleet.some(
          (o) =>
            o !== ac &&
            !o.rotor &&
            isGrounded(o) &&
            Math.abs(o.pos.z - AIRFIELD.taxiwayZ) < 6 &&
            Math.abs(ac.pos.z - AIRFIELD.taxiwayZ) < 6 &&
            o.pos.x < ac.pos.x &&
            ac.pos.x - o.pos.x < 25,
        ),
      onWaypoint: (ac) => this.advanceWaypoint(ac),
      onPhase: (ac, from) => this.onPhase(ac, from),
      onDeviation: (ac) => this.push('warn', `${ac.id}, ${NFZ.name} yasak bölgesini dolanıyor`, ac.id),
      onGoAround: (ac) => this.push('warn', `${ac.id} pas geçti, yeniden yaklaşıyor`, ac.id),
    };
    this.push('ok', `Radar devrede, ${this.fleet.length} araç izleniyor`);
  }

  get = (id: string | null): Aircraft | undefined => (id ? this.fleet.find((a) => a.id === id) : undefined);

  push(level: LogLevel, text: string, aircraftId?: string): void {
    this.log = [{ id: this.nextLog++, time: this.time, level, text, aircraftId }, ...this.log].slice(0, MAX_LOG);
  }

  /** Simülasyonu `dt` sim-saniyesi ilerletir. */
  advance(dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-6));
    for (let i = 0; i < steps; i++) this.step(dt / steps);
  }

  private step(dt: number): void {
    this.time += dt;
    const gust = 1 + 0.18 * Math.sin(this.time * 0.37) + 0.1 * Math.sin(this.time * 1.13 + 2);
    const w = windVector(this.wind);
    this.ctx.wind.x = w.x * gust;
    this.ctx.wind.z = w.z * gust;

    for (const ev of this.tcas.update(this.fleet, this.time)) {
      const { a, b, distance, level } = ev.alert;
      const m = Math.round((distance * METERS_PER_UNIT) / 10) * 10;
      if (ev.type === 'cleared') {
        if (level === 'resolution') this.push('ok', `${a} ile ${b} ayrıldı, çakışma çözüldü`, a);
      } else if (level === 'resolution') {
        this.push('alert', `Çarpışma riski: ${a} ile ${b}, ${m} m`, a);
      } else this.push('warn', `Yakın trafik: ${a} ile ${b}, ${m} m`, a);
    }
    this.alerts = this.tcas.alerts;

    for (const ac of this.fleet) {
      stepAircraft(ac, this.ctx, dt);
      this.checkFuel(ac);
      const inNfz = nfzDistance(ac.pos.x, ac.pos.z) < 0;
      if (inNfz && !this.inside.has(ac.id)) {
        this.inside.add(ac.id);
        this.nfzBreaches++;
        this.push('alert', `${ac.id} yasak bölgeyi ihlal etti`, ac.id);
      } else if (!inNfz) this.inside.delete(ac.id);
    }
    this.updateMissions(dt);
  }

  private checkFuel(ac: Aircraft): void {
    if (ac.fuel < FUEL.bingo && (ac.phase === 'enroute' || ac.phase === 'loiter')) {
      this.abortMission(ac, 'enerji azaldı');
      this.push('warn', `${ac.id} ${ac.electric ? 'bataryası' : 'yakıtı'} %${Math.round(ac.fuel)}, üsse dönüyor`, ac.id);
      ac.drillSpeed = null;
      setPhase(ac, 'rtb', this.ctx);
    }
  }

  private requestRunway(ac: Aircraft): boolean {
    if (this.runwayOwner === ac.id) return true;
    const entry = this.runwayQueue.get(ac.id) ?? { since: this.time, last: this.time };
    entry.last = this.time;
    this.runwayQueue.set(ac.id, entry);
    for (const [id, e] of this.runwayQueue) if (this.time - e.last > 2) this.runwayQueue.delete(id);
    if (this.runwayOwner) return false;

    const rank = (id: string) => {
      const o = this.get(id)!;
      const airborne = !isGrounded(o);
      return (o.emergency ? 0 : airborne && o.fuel < FUEL.critical ? 1 : 2) * 1e6 + this.runwayQueue.get(id)!.since;
    };
    const best = [...this.runwayQueue.keys()].sort((p, q) => rank(p) - rank(q))[0];
    if (best !== ac.id) return false;
    this.runwayQueue.delete(ac.id);
    this.runwayOwner = ac.id;
    return true;
  }

  private advanceWaypoint(ac: Aircraft): void {
    const wp = ac.waypoints.shift();
    ac.avoidSide = 0;
    if (wp) {
      if (wp.source === 'mission') {
        ac.waypoints.unshift(wp);
        const m = this.missions.find((x) => x.id === ac.missionId);
        if (m) m.state = 'onStation';
        setPhase(ac, 'loiter', this.ctx);
        this.push('info', `${ac.id} görev alanında: ${m?.title ?? wp.name}`, ac.id);
        return;
      }
      if (wp.source === 'drill') ac.drillSpeed = null;
      else if (wp.source === 'user') this.push('ok', `${ac.id}, ${wp.name} noktasına ulaştı`, ac.id);
      else if (this.rnd() < 0.7) this.push('info', `${ac.id}, ${wp.name} üzerinden geçti`, ac.id);
    }
    extendRoute(ac, this.rnd);
  }

  private onPhase(ac: Aircraft, from: Phase): void {
    switch (ac.phase) {
      case 'hold':
        this.push('info', `${ac.id} pist için bekleme turunda`, ac.id);
        break;
      case 'approach':
        this.push('info', `${ac.id} pist 09 için son yaklaşmada`, ac.id);
        break;
      case 'padDescent':
        this.push('info', `${ac.id} iniş pedine alçalıyor`, ac.id);
        break;
      case 'rollout':
        this.push('ok', `${ac.id} indi`, ac.id);
        break;
      case 'service':
        if (from === 'padDescent') this.push('ok', `${ac.id} indi`, ac.id);
        if (ac.emergency) {
          this.push('ok', `${ac.id} yerde, acil durum kapandı`, ac.id);
          ac.emergency = null;
          ac.squawk = String(2100 + Math.floor(this.rnd() * 8) * 10 + Math.floor(this.rnd() * 8));
        }
        break;
      case 'takeoff':
        this.push('info', `${ac.id} kalkış yapıyor`, ac.id);
        break;
      case 'padClimb':
        this.push('info', `${ac.id} pedden yükseliyor`, ac.id);
        break;
      case 'enroute':
        extendRoute(ac, this.rnd);
        break;
      default:
        break;
    }
  }

  private updateMissions(dt: number): void {
    for (const m of this.missions) {
      if (m.state !== 'onStation') continue;
      m.stationTime -= dt;
      if (m.stationTime > 0) continue;
      m.state = 'done';
      const ac = this.get(m.aircraftId);
      if (ac) {
        this.clearMission(ac);
        if (ac.phase === 'loiter') setPhase(ac, 'enroute', this.ctx);
        this.push('ok', `${ac.id} görevi tamamladı: ${m.title}`, ac.id);
      }
    }
    if (this.missions.length > 12) this.missions = this.missions.filter((m) => m.state === 'enroute' || m.state === 'onStation');
  }

  private clearMission(ac: Aircraft): void {
    ac.missionId = null;
    ac.waypoints = ac.waypoints.filter((w) => w.source !== 'mission');
    extendRoute(ac, this.rnd);
  }

  private abortMission(ac: Aircraft, reason: string): void {
    const m = this.missions.find((x) => x.id === ac.missionId);
    if (!m) return;
    m.state = 'aborted';
    this.clearMission(ac);
    this.push('warn', `${m.title} yarıda kaldı: ${reason}`, ac.id);
  }

  // ── Kule komutları ──────────────────────────────────────────────

  /** Aracın önüne yeni nokta ekler; mevcut görev rotası sonrasında sürer. */
  assignWaypoint(id: string, x: number, z: number, alt: number): Waypoint | null {
    const ac = this.get(id);
    if (!ac) return null;
    if (ac.emergency) {
      this.push('warn', `${id} acil durumda, rota değiştirilemez`, id);
      return null;
    }
    if (ac.fuel < FUEL.bingo && !isGrounded(ac)) {
      this.push('warn', `${id} enerjisi yetersiz, yeni nokta alamaz`, id);
      return null;
    }
    const lim = WORLD_HALF - 40;
    const p = pushOutOfNfz(clamp(x, -lim, lim), clamp(z, -lim, lim));
    const wp: Waypoint = {
      id: makeWaypointId(),
      name: `N${String(this.nextUserPoint++).padStart(2, '0')}`,
      x: p.x,
      z: p.z,
      alt: clamp(alt, ALT_RANGE.min, ALT_RANGE.max),
      source: 'user',
    };
    let i = 0;
    while (ac.waypoints[i]?.source === 'user') i++;
    ac.waypoints.splice(i, 0, wp);
    if (ac.phase === 'rtb' || ac.phase === 'hold') {
      this.ctx.releaseRunway(ac);
      setPhase(ac, 'enroute', this.ctx);
    } else if (ac.phase === 'loiter') {
      const m = this.missions.find((k) => k.id === ac.missionId);
      if (m) m.state = 'enroute';
      setPhase(ac, 'enroute', this.ctx);
    }
    this.push('info', `${id} için ${wp.name} atandı`, id);
    if (p.moved) this.push('warn', `${wp.name} yasak bölgenin dışına kaydırıldı`, id);
    return wp;
  }

  removeWaypoint(id: string, waypointId: number): void {
    const ac = this.get(id);
    const wp = ac?.waypoints.find((w) => w.id === waypointId);
    if (!ac || !wp) return;
    if (wp.source === 'mission') {
      this.abortMission(ac, 'kule iptal etti');
      if (ac.phase === 'loiter') setPhase(ac, 'enroute', this.ctx);
      return;
    }
    if (wp.source === 'drill') ac.drillSpeed = null;
    ac.waypoints = ac.waypoints.filter((w) => w.id !== waypointId);
    extendRoute(ac, this.rnd);
    this.push('info', `${id} rotasından ${wp.name} çıkarıldı`, id);
  }

  canReturn(ac: Aircraft): boolean {
    return ac.phase === 'enroute' || ac.phase === 'loiter';
  }

  returnToBase(id: string): void {
    const ac = this.get(id);
    if (!ac || !this.canReturn(ac)) return;
    this.abortMission(ac, 'üsse çağrıldı');
    ac.drillSpeed = null;
    this.push('info', `${id} üsse çağrıldı`, id);
    setPhase(ac, 'rtb', this.ctx);
  }

  /** Acil durum: seçili araç uygunsa o, değilse rastgele bir araç. */
  triggerEmergency(preferredId: string | null): string | null {
    const eligible = this.fleet.filter(
      (a) => !a.emergency && ['enroute', 'loiter', 'rtb', 'hold'].includes(a.phase),
    );
    const ac = eligible.find((a) => a.id === preferredId) ?? eligible[Math.floor(this.rnd() * eligible.length)];
    if (!ac) {
      this.push('info', 'Acil durum verilebilecek havada araç yok');
      return null;
    }
    const kinds: EmergencyKind[] = ['engine', 'link', 'power'];
    const kind = kinds[Math.floor(this.rnd() * kinds.length)];
    this.abortMission(ac, EMERGENCY_TEXT[kind]);
    ac.emergency = kind;
    ac.squawk = EMERGENCY_SQUAWK[kind];
    ac.drillSpeed = null;
    this.push('alert', `Acil durum: ${ac.id}, ${EMERGENCY_TEXT[kind]}. Kod ${ac.squawk}, iniş önceliği verildi`, ac.id);
    if (ac.phase !== 'rtb') setPhase(ac, 'rtb', this.ctx);
    return ac.id;
  }

  /** Yeni görev üretir ve en uygun aracı yönlendirir. */
  dispatchMission(): string | null {
    const spec = pickMission(this.rnd);
    const free = this.fleet.filter(
      (a) => a.phase === 'enroute' && !a.emergency && a.missionId === null && a.drillSpeed === null && a.fuel > 35,
    );
    const pool = free.filter((a) => a.role === spec.role);
    const ac = (pool.length ? pool : free).sort(
      (p, q) => Math.hypot(p.pos.x - spec.x, p.pos.z - spec.z) - Math.hypot(q.pos.x - spec.x, q.pos.z - spec.z),
    )[0];
    if (!ac) {
      this.push('warn', 'Yeni görev için boşta araç yok');
      return null;
    }
    const id = this.nextMission++;
    this.missions.push({
      id,
      title: spec.title,
      aircraftId: ac.id,
      x: spec.x,
      z: spec.z,
      state: 'enroute',
      stationTime: spec.stationTime,
    });
    ac.missionId = id;
    ac.waypoints.unshift({
      id: makeWaypointId(),
      name: `G${String(id).padStart(2, '0')}`,
      x: spec.x,
      z: spec.z,
      alt: spec.alt,
      source: 'mission',
    });
    this.push('info', `Yeni görev: ${spec.title}. ${ac.id} yönlendirildi`, ac.id);
    return ac.id;
  }

  /** İki aracı aynı noktada, aynı irtifada buluşturarak TCAS'ı sınar. */
  triggerConflictDrill(): string | null {
    const free = this.fleet.filter(
      (a) => a.phase === 'enroute' && !a.emergency && a.missionId === null && a.drillSpeed === null && tcasActive(a),
    );
    let best: { a: Aircraft; b: Aircraft; x: number; z: number; t: number; score: number } | null = null;
    for (let i = 0; i < free.length; i++) {
      for (let j = i + 1; j < free.length; j++) {
        const a = free[i];
        const b = free[j];
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        if (d < 260) continue;
        const f = a.cruiseSpeed / (a.cruiseSpeed + b.cruiseSpeed);
        const x = a.pos.x + (b.pos.x - a.pos.x) * f;
        const z = a.pos.z + (b.pos.z - a.pos.z) * f;
        if (nfzDistance(x, z) < 120 || segmentHitsNfz(a.pos.x, a.pos.z, b.pos.x, b.pos.z)) continue;
        const t = d / (a.cruiseSpeed + b.cruiseSpeed);
        const score = t + Math.abs(a.pos.y - b.pos.y) * 0.12;
        if (!best || score < best.score) best = { a, b, x, z, t, score };
      }
    }
    if (!best) {
      this.push('info', 'Tatbikat için uygun iki araç yok');
      return null;
    }
    const { a, b, x, z } = best;
    const alt = clamp((a.pos.y + b.pos.y) / 2, 128, 230);
    for (const ac of [a, b]) {
      ac.drillSpeed = ac.cruiseSpeed;
      ac.waypoints.unshift({ id: makeWaypointId(), name: 'TATBİKAT', x, z, alt, source: 'drill' });
    }
    this.push('warn', `Çakışma tatbikatı: ${a.id} ile ${b.id} karşılıklı yönlendirildi`, a.id);
    return a.id;
  }

  /** Yalnızca en az iki aracın karıştığı çözüm düzeyindeki uyarılar. */
  get criticalAlert(): ProximityAlert | undefined {
    return this.alerts.find((a) => a.level === 'resolution');
  }
}

export const RA_RANGE_METERS = TCAS.raRange * METERS_PER_UNIT;
