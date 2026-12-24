import type { Building } from '../types';
import { AIRFIELD, CITY, NFZ } from './config';
import { fbm, mulberry32 } from './math';
import { terrainHeight } from './terrain';

/** Izgara planlı şehir: merkeze doğru yükselen, kademeli kuleler. */
export function generateCity(seed = 2047): Building[] {
  const rnd = mulberry32(seed);
  const out: Building[] = [];
  const n = Math.ceil(CITY.radius / CITY.pitch);
  const lot = CITY.pitch - CITY.street;

  for (let i = -n; i < n; i++) {
    for (let j = -n; j < n; j++) {
      const cx = CITY.x + (i + 0.5) * CITY.pitch;
      const cz = CITY.z + (j + 0.5) * CITY.pitch;
      const dist = Math.hypot(cx - CITY.x, cz - CITY.z);
      const density = fbm(cx * 0.011, cz * 0.011, 3);
      if (dist > CITY.radius * (0.78 + density * 0.4)) continue;
      if (rnd() < 0.05) continue;

      const core = Math.exp(-((dist / (CITY.radius * 0.42)) ** 2));
      const base = terrainHeight(cx, cz);
      const tower = core > 0.35 && rnd() < 0.55;

      if (tower) {
        const h = Math.min(CITY.maxHeight, 30 + core * 48 * (0.55 + rnd() * 0.75) + density * 10);
        const w = lot * (0.55 + rnd() * 0.3);
        const d = lot * (0.55 + rnd() * 0.3);
        const s = rnd();
        out.push({ x: cx, z: cz, y: base, w: lot * 0.94, d: lot * 0.94, h: 5 + rnd() * 5, seed: s });
        out.push({ x: cx, z: cz, y: base, w, d, h: h * 0.72, seed: s + 0.13 });
        out.push({ x: cx, z: cz, y: base, w: w * 0.68, d: d * 0.68, h, seed: s + 0.29 });
      } else {
        const split = rnd() < 0.7 ? 2 : 1;
        const cell = lot / split;
        for (let a = 0; a < split; a++) {
          for (let b = 0; b < split; b++) {
            if (split === 2 && rnd() < 0.12) continue;
            const h = 5 + rnd() * 9 + core * 34 * rnd() + density * 8;
            out.push({
              x: cx + (a - (split - 1) / 2) * cell,
              z: cz + (b - (split - 1) / 2) * cell,
              y: base,
              w: cell * (0.68 + rnd() * 0.22),
              d: cell * (0.68 + rnd() * 0.22),
              h,
              seed: rnd(),
            });
          }
        }
      }
    }
  }

  // Şehir dışına dağılmış alçak yapılar.
  for (let k = 0; k < 260; k++) {
    const a = rnd() * Math.PI * 2;
    const r = CITY.radius * (0.95 + rnd() * 1.1);
    const x = CITY.x + Math.cos(a) * r;
    const z = CITY.z + Math.sin(a) * r;
    if (Math.hypot(x - NFZ.x, z - NFZ.z) < NFZ.radius) continue;
    if (Math.abs(z - AIRFIELD.runwayZ) < 130 && x < -180) continue;
    const y = terrainHeight(x, z);
    if (y < 1) continue;
    out.push({ x, z, y: y - 1.5, w: 5 + rnd() * 7, d: 5 + rnd() * 7, h: 4.5 + rnd() * 7, seed: rnd() });
  }
  return out;
}
