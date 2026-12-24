import type { Vec3, Wind } from '../types';
import { APPROACH, AIRFIELD, KT_PER_UPS, NFZ } from './config';
import { DEG, TAU, bearing, clamp, wrapPi } from './math';

export interface NavFix {
  name: string;
  x: number;
  z: number;
}

/** Bölgenin sabit seyrüsefer noktaları (beş harfli ICAO tarzı adlar). */
export const FIXES: readonly NavFix[] = [
  { name: 'MARTI', x: 700, z: 40 },
  { name: 'LODOS', x: 110, z: 640 },
  { name: 'KAVAK', x: -330, z: -560 },
  { name: 'TEPEK', x: -760, z: -330 },
  { name: 'SIRTI', x: -820, z: -760 },
  { name: 'POYRA', x: 180, z: -780 },
  { name: 'YILDZ', x: 640, z: -700 },
  { name: 'KORFE', x: 850, z: -330 },
  { name: 'LIMAN', x: 780, z: 330 },
  { name: 'BALAT', x: 60, z: -110 },
  { name: 'GALAT', x: 330, z: -300 },
  { name: 'VADIN', x: -480, z: -60 },
  { name: 'ORMAN', x: -860, z: 90 },
  { name: 'SAHIL', x: 330, z: 800 },
  { name: 'KULEL', x: -150, z: 190 },
  { name: 'DORUK', x: -90, z: -430 },
];

const SAFE_R = NFZ.radius + NFZ.margin;

export const nfzDistance = (x: number, z: number) => Math.hypot(x - NFZ.x, z - NFZ.z) - NFZ.radius;

/** Yasak bölgeye düşen bir noktayı güvenli sınırın dışına taşır. */
export function pushOutOfNfz(x: number, z: number): { x: number; z: number; moved: boolean } {
  const dx = x - NFZ.x;
  const dz = z - NFZ.z;
  const d = Math.hypot(dx, dz);
  const min = SAFE_R + 22;
  if (d >= min) return { x, z, moved: false };
  const k = d < 1e-3 ? 0 : min / d;
  return k === 0
    ? { x: NFZ.x - min, z: NFZ.z, moved: true }
    : { x: NFZ.x + dx * k, z: NFZ.z + dz * k, moved: true };
}

/** a→b doğru parçası güvenlik çemberini kesiyor mu? */
export function segmentHitsNfz(ax: number, az: number, bx: number, bz: number, r = SAFE_R): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 < 1e-6 ? 0 : clamp(((NFZ.x - ax) * dx + (NFZ.z - az) * dz) / len2, 0, 1);
  return Math.hypot(ax + dx * t - NFZ.x, az + dz * t - NFZ.z) < r;
}

export interface Steering {
  /** İstenen yer izi (rad). */
  course: number;
  side: -1 | 0 | 1;
  deviating: boolean;
}

/**
 * Yasak bölge kaçınması: hedefe giden doğru çemberi kesiyorsa teğet yöne
 * dönülür. Seçilen taraf, araç bölgeyi geçene kadar korunur.
 */
export function steerAroundNfz(pos: Vec3, tx: number, tz: number, prevSide: -1 | 0 | 1): Steering {
  const direct = bearing(tx - pos.x, tz - pos.z);
  const cx = NFZ.x - pos.x;
  const cz = NFZ.z - pos.z;
  const d = Math.hypot(cx, cz);
  const inside = d < SAFE_R;
  if (!inside && !segmentHitsNfz(pos.x, pos.z, tx, tz, SAFE_R - 1)) {
    return { course: direct, side: 0, deviating: false };
  }

  const toCenter = bearing(cx, cz);
  let side = prevSide;
  if (side === 0) side = wrapPi(direct - toCenter) >= 0 ? 1 : -1;

  if (inside) {
    const depth = clamp((SAFE_R - d) / NFZ.margin, 0, 1);
    // Hedef zaten bölgeden uzaklaştırıyorsa düz devam et.
    if (Math.abs(wrapPi(direct - toCenter)) > Math.PI / 2 + depth * 0.8) {
      return { course: direct, side: 0, deviating: false };
    }
    return { course: toCenter + side * (Math.PI / 2 + depth * 1.1), side, deviating: true };
  }
  return { course: toCenter + side * Math.asin(clamp(SAFE_R / d, 0, 1)), side, deviating: true };
}

/** Harita ve 3B rota çizgisi için: a→b bacağının yasak bölgeyi dolanan hali. */
export function legPoints(ax: number, az: number, bx: number, bz: number): Array<{ x: number; z: number }> {
  if (!segmentHitsNfz(ax, az, bx, bz)) return [{ x: bx, z: bz }];
  const r = SAFE_R + 1;
  const polar = (x: number, z: number) => ({ a: Math.atan2(z - NFZ.z, x - NFZ.x), d: Math.hypot(x - NFZ.x, z - NFZ.z) });
  const A = polar(ax, az);
  const B = polar(bx, bz);
  const ga = A.d > r ? Math.acos(r / A.d) : 0;
  const gb = B.d > r ? Math.acos(r / B.d) : 0;
  const s = wrapPi(B.a - A.a) >= 0 ? 1 : -1;
  const start = A.a + s * ga;
  let sweep = s * (B.a - s * gb - start);
  sweep = ((sweep % TAU) + TAU) % TAU;
  if (sweep > Math.PI) sweep = 0;
  const pts: Array<{ x: number; z: number }> = [];
  const steps = Math.max(1, Math.ceil(sweep / 0.16));
  for (let i = 0; i <= steps; i++) {
    const a = start + (s * sweep * i) / steps;
    pts.push({ x: NFZ.x + Math.cos(a) * r, z: NFZ.z + Math.sin(a) * r });
  }
  pts.push({ x: bx, z: bz });
  return pts;
}

/** Rüzgar vektörü (birim/s) — rüzgarın gittiği yöne doğru. */
export function windVector(wind: Wind): { x: number; z: number } {
  const to = wind.from * DEG + Math.PI;
  const s = wind.speed / KT_PER_UPS;
  return { x: Math.sin(to) * s, z: -Math.cos(to) * s };
}

/** İstenen yer izini tutmak için gereken burun yönü (yengeç açısı). */
export function crabHeading(course: number, airspeed: number, w: { x: number; z: number }): number {
  const cross = w.x * Math.cos(course) + w.z * Math.sin(course);
  return course - Math.asin(clamp(cross / Math.max(airspeed, 1), -0.7, 0.7));
}

/** Süzülüş hattının x konumundaki yüksekliği. */
export const glideAlt = (x: number) =>
  AIRFIELD.y + clamp((AIRFIELD.touchdownX - x) * APPROACH.slope, 0, APPROACH.fixAlt - AIRFIELD.y);

/** Yaklaşma giriş noktası; araç hangi taraftan geliyorsa o taraftaki taban bacağı. */
export const approachFix = (z: number) => ({
  x: APPROACH.fixX,
  z: AIRFIELD.runwayZ + (z < AIRFIELD.runwayZ ? -1 : 1) * APPROACH.fixOffsetZ,
});

/** `sweep` açılı dönüş yayının yasak bölgeye en yakın mesafesi (negatif: içinde). */
export function arcClearance(pos: Vec3, heading: number, sweep: number, radius: number): number {
  const s = Math.sign(sweep) || 1;
  const cx = pos.x + Math.cos(heading) * radius * s;
  const cz = pos.z + Math.sin(heading) * radius * s;
  const n = Math.max(4, Math.ceil(Math.abs(sweep) / 0.22));
  let min = Infinity;
  for (let i = 1; i <= n; i++) {
    const h = heading + (sweep * i) / n;
    min = Math.min(min, nfzDistance(cx - Math.cos(h) * radius * s, cz - Math.sin(h) * radius * s));
  }
  return min;
}
