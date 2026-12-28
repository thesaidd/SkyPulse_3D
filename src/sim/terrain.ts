import { AIRFIELD, CITY, NFZ } from './config';
import { fbm, smoothstep } from './math';

/** Güneydoğudaki kıyının ötesinde deniz başlar. */
const coastDistance = (x: number, z: number) =>
  x * 0.55 + z * 0.835 - 790 - Math.sin(x * 0.006) * 42 - Math.sin(z * 0.011 + 1.3) * 26;

/** Arazi yüksekliği (birim). Şehir, havalimanı ve yaklaşma koridoru düzdür. */
export function terrainHeight(x: number, z: number): number {
  const city = smoothstep(CITY.radius + 30, CITY.radius + 480, Math.hypot(x - CITY.x, z - CITY.z));
  const plant = smoothstep(NFZ.radius * 0.7, NFZ.radius * 2.2, Math.hypot(x - NFZ.x, z - NFZ.z));

  const dx = Math.max(-1330 - x, x + 180, 0);
  const dz = Math.max(Math.abs(z - AIRFIELD.runwayZ) - 95, 0);
  const field = smoothstep(0, 330, Math.hypot(dx, dz));

  const n = fbm(x * 0.0026 + 5.2, z * 0.0026 - 3.7);
  const ridge = 1 - Math.abs(fbm(x * 0.0017 - 11, z * 0.0017 + 4) * 2 - 1);
  const hills = Math.max(0, n * 95 + ridge * ridge * 95 - 62);
  let h = AIRFIELD.y + hills * city * plant * field;

  const sea = smoothstep(-90, 70, coastDistance(x, z));
  h = h * (1 - sea) - 9 * sea;
  return h;
}

export const isWater = (x: number, z: number) => terrainHeight(x, z) < 0;
