import type { Aircraft, AlertLevel, ProximityAlert } from '../types';
import { AIRFIELD, MIN_CITY_ALT, TCAS } from './config';
import { wrapPi } from './math';
import { nfzDistance } from './navigation';

export interface PairGeometry {
  horizontal: number;
  vertical: number;
  distance: number;
  /** En yakın yaklaşma anına kalan süre; uzaklaşıyorsa negatif. */
  tcpa: number;
  miss: number;
  verticalAtCpa: number;
}

export function pairGeometry(a: Aircraft, b: Aircraft): PairGeometry {
  const rx = b.pos.x - a.pos.x;
  const rz = b.pos.z - a.pos.z;
  const ry = b.pos.y - a.pos.y;
  const vx = b.vel.x - a.vel.x;
  const vz = b.vel.z - a.vel.z;
  const vy = b.vel.y - a.vel.y;
  const v2 = vx * vx + vz * vz;
  const horizontal = Math.hypot(rx, rz);
  const tcpa = v2 < 0.5 ? (horizontal < TCAS.raRange ? 0 : 999) : -(rx * vx + rz * vz) / v2;
  const t = Math.max(0, Math.min(tcpa, 30));
  return {
    horizontal,
    vertical: Math.abs(ry),
    distance: Math.hypot(horizontal, ry),
    tcpa,
    miss: Math.hypot(rx + vx * t, rz + vz * t),
    verticalAtCpa: Math.abs(ry + vy * t),
  };
}

/** TCAS yalnızca seyir halindeki araçlara uygulanır; iniş/kalkış trafiği kule ayrımındadır. */
export const tcasActive = (a: Aircraft) =>
  a.pos.y > AIRFIELD.y + 40 &&
  a.phase !== 'approach' &&
  a.phase !== 'rollout' &&
  a.phase !== 'takeoff';

/** Çözülmüş bir çift, yatayda ayrışana kadar en az `advisory` düzeyinde izlenir. */
export function classify(g: PairGeometry, active: boolean, resolved = active): AlertLevel {
  const closing = g.tcpa > 0;
  const vert = closing ? Math.min(g.vertical, g.verticalAtCpa) : g.vertical;
  const near = g.horizontal < TCAS.clearRange || (closing && g.tcpa < TCAS.taTau && g.miss < TCAS.raMiss * 1.3);

  if (vert < TCAS.raVertical) {
    if (closing && g.tcpa < TCAS.raTau && g.miss < TCAS.raMiss) return 'resolution';
    if (g.horizontal < TCAS.raRange) return 'resolution';
  }
  // Histerezis: başlayan çözüm, dikey ayrılma sağlanana kadar bırakılmaz.
  if (active && near && vert < TCAS.safeVertical) return 'resolution';
  if (resolved && near) return 'advisory';
  if (vert < TCAS.taVertical) {
    if (closing && g.tcpa < TCAS.taTau && g.miss < TCAS.taMiss) return 'advisory';
    if (g.horizontal < TCAS.taRange) return 'advisory';
  }
  return 'none';
}

const HOLD_SECONDS = 2.5;

export interface TcasEvent {
  type: 'raised' | 'upgraded' | 'cleared';
  alert: ProximityAlert;
}

/** Çift bazlı yakınlık takibi ve eşgüdümlü dikey kaçınma komutları. */
export class Tcas {
  private pairs = new Map<string, ProximityAlert>();

  get alerts(): ProximityAlert[] {
    return [...this.pairs.values()].sort((p, q) =>
      p.level === q.level ? p.distance - q.distance : p.level === 'resolution' ? -1 : 1,
    );
  }

  update(fleet: readonly Aircraft[], time: number): TcasEvent[] {
    const events: TcasEvent[] = [];
    const nearest = new Map<string, number>();
    for (const a of fleet) {
      a.alert = 'none';
      a.raSense = 0;
      a.raTurn = 0;
      a.raHold = false;
    }

    for (let i = 0; i < fleet.length; i++) {
      for (let j = i + 1; j < fleet.length; j++) {
        const a = fleet[i];
        const b = fleet[j];
        const key = `${a.id}|${b.id}`;
        const prev = this.pairs.get(key);
        let level: AlertLevel = 'none';
        let g: PairGeometry | null = null;
        if (tcasActive(a) && tcasActive(b)) {
          g = pairGeometry(a, b);
          level = classify(g, prev?.level === 'resolution', prev?.resolved);
        }
        const measured = level;
        // Uyarı titremesin: çözüm hemen düşmez, kısa süre seviye korunur.
        if (g && prev?.level === 'resolution' && level !== 'resolution' && time - prev.lastSeen < HOLD_SECONDS) {
          level = 'resolution';
        }
        if (level === 'none' || !g) {
          if (prev) {
            this.pairs.delete(key);
            events.push({ type: 'cleared', alert: prev });
          }
          continue;
        }

        const resolved = prev?.resolved || level === 'resolution';
        const alert: ProximityAlert = {
          resolved,
          key,
          a: a.id,
          b: b.id,
          level,
          distance: g.distance,
          tcpa: Math.max(0, g.tcpa),
          since: prev?.since ?? time,
          lastSeen: measured === level ? time : (prev?.lastSeen ?? time),
        };
        this.pairs.set(key, alert);
        if (!prev) events.push({ type: 'raised', alert });
        else if (prev.level === 'advisory' && level === 'resolution') events.push({ type: 'upgraded', alert });

        else if (prev.level === 'resolution' && level === 'advisory') events.push({ type: 'cleared', alert: prev });

        for (const ac of [a, b]) if (ac.alert !== 'resolution') ac.alert = level;
        if (level === 'resolution') this.resolve(a, b, g, nearest);
        else if (resolved) for (const ac of [a, b]) if (ac.raSense === 0) ac.raHold = true;
      }
    }
    return events;
  }

  private resolve(a: Aircraft, b: Aircraft, g: PairGeometry, nearest: Map<string, number>): void {
    const upper = a.pos.y === b.pos.y ? a : a.pos.y > b.pos.y ? a : b;
    const lower = upper === a ? b : a;
    const apply = (ac: Aircraft, sense: -1 | 1, turn: number) => {
      if ((nearest.get(ac.id) ?? Infinity) < g.distance) return;
      nearest.set(ac.id, g.distance);
      const separated = g.vertical > TCAS.safeVertical;
      ac.raHold = separated;
      ac.raSense = separated ? 0 : sense;
      ac.raTurn = separated ? 0 : turn;
    };
    // Karşılaşma başa başsa iki araç da sağa kırar; yasak bölgeye yakınken yalnız dikey manevra.
    const headOn = Math.abs(wrapPi(a.heading - b.heading)) > 2.1 && g.tcpa > 0;
    const turnFor = (ac: Aircraft) => (headOn && nfzDistance(ac.pos.x, ac.pos.z) > 130 ? 0.4 : 0);
    apply(upper, 1, turnFor(upper));
    if (lower.pos.y > MIN_CITY_ALT + 2) apply(lower, -1, turnFor(lower));
  }
}
