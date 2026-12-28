/** Harita yerleşimi: yollar, tarlalar, orman yoğunluğu ve binalar. Hepsi haritadan türetilir. */
import { mulberry32 } from '../sim/math';
import { fbm, smooth, type Flat, type MapDef } from './maps';

export const AREA = 2600;
export const MASK_N = 1024;
export interface Building { x: number; z: number; y: number; w: number; d: number; h: number; rot: number; kind: 'ev' | 'blok' | 'yikik'; tint: number; roof: number }
export interface Layout {
  /** R yol, G orman, B yerleşim zemini, A tarla (0 yok). */
  mask: Uint8Array;
  /** Su derinliği 0..20 m, 0..255. */
  depth: Uint8Array;
  buildings: Building[];
  cars: { x: number; z: number; rot: number }[];
  /** Köprülerin iki ucu; y tabliye yüksekliğidir. */
  bridges: { a: [number, number, number]; b: [number, number, number] }[];
  at(x: number, z: number, ch: 0 | 1 | 2 | 3): number;
}
type P = [number, number];

/** Eğimi az yolu seçen A*: yamaçta kendiliğinden kıvrılan dağ yolları çıkar. */
function findRoad(m: MapDef, a: P, b: P): P[] | null {
  const N = 104, cell = AREA / N;
  const id = (x: number, z: number) => Math.min(N - 1, Math.max(0, Math.floor((z + AREA / 2) / cell))) * N + Math.min(N - 1, Math.max(0, Math.floor((x + AREA / 2) / cell)));
  const h = new Float32Array(N * N), pos = (i: number): P => [((i % N) + 0.5) * cell - AREA / 2, (Math.floor(i / N) + 0.5) * cell - AREA / 2];
  for (let i = 0; i < N * N; i++) h[i] = m.height(...pos(i));
  const start = id(...a), goal = id(...b), cost = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1);
  const buckets: number[][] = [[start]];
  cost[start] = 0;
  for (let c = 0; c < buckets.length; c++) for (const i of buckets[c] ?? []) {
    if (i === goal) { c = buckets.length; break; }
    if (Math.floor(cost[i]) !== c) continue;
    const x = i % N, z = Math.floor(i / N);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dz) || x + dx < 0 || x + dx >= N || z + dz < 0 || z + dz >= N) continue;
      const j = (z + dz) * N + x + dx, len = Math.hypot(dx, dz), rise = Math.abs(h[j] - h[i]) / (cell * len);
      if (m.id === 'ada' && h[j] < 2) continue;
      const w = cost[i] + len * (2 + rise * 34 + (h[j] < 4 ? 14 : 0));
      if (w < cost[j]) { cost[j] = w; from[j] = i; (buckets[Math.floor(w)] ??= []).push(j); }
    }
  }
  if (from[goal] < 0) return null;
  let path: P[] = [];
  for (let i = goal; i >= 0; i = from[i]) path.push(pos(i));
  for (let k = 0; k < 3; k++) {
    const q: P[] = [path[0]];
    for (let i = 0; i < path.length - 1; i++) {
      const [p, n] = [path[i], path[i + 1]];
      q.push([p[0] * 0.75 + n[0] * 0.25, p[1] * 0.75 + n[1] * 0.25], [p[0] * 0.25 + n[0] * 0.75, p[1] * 0.25 + n[1] * 0.75]);
    }
    q.push(path[path.length - 1]);
    path = q;
  }
  return path;
}

export function makeLayout(m: MapDef): Layout {
  const rnd = mulberry32(m.id.charCodeAt(0) * 91 + m.id.length), N = MASK_N, k = N / AREA;
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, N, N);
    g.setTransform(k, 0, 0, k, N / 2, N / 2);
    g.lineCap = g.lineJoin = 'round';
    return g;
  };
  const road = layer(), town = layer(), field = layer();
  const buildings: Building[] = [], cars: Layout['cars'] = [], bridges: Layout['bridges'] = [];
  const stroke = (pts: P[], w: number, shade = 255) => {
    road.strokeStyle = `rgb(${shade},${shade},${shade})`;
    road.lineWidth = w;
    road.beginPath();
    pts.forEach(([x, z], i) => (i ? road.lineTo(x, z) : road.moveTo(x, z)));
    road.stroke();
  };

  /** Yolun suya girdiği yerleri kıyıdan kıyıya geçen köprülere çevirir. */
  const span = (path: P[]) => {
    const pts: P[] = [];
    for (let i = 0; i < path.length - 1; i++) {
      const [p, q] = [path[i], path[i + 1]], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
      for (let k = 0; k < n; k++) pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
    }
    const y = pts.map((p) => m.height(...p));
    for (let i = 0; i < pts.length; i++) {
      if (y[i] > 1.5) continue;
      let a = i, b = i;
      while (b < pts.length - 1 && y[b] < 1.5) b++;
      for (let k = 0; k < 16 && a > 0 && y[a] < 8.5; k++) a--;
      for (let k = 0; k < 16 && b < pts.length - 1 && y[b] < 8.5; k++) b++;
      if (!bridges.some((o) => Math.hypot(o.a[0] - pts[a][0], o.a[2] - pts[a][1]) < 30)) bridges.push({ a: [pts[a][0], y[a] + 0.7, pts[a][1]], b: [pts[b][0], y[b] + 0.7, pts[b][1]] });
      i = b;
    }
  };

  const towns = m.flats.filter((f) => f.town), [bx, bz] = m.base;
  if (m.id !== 'kutup' || towns.length) {
    let prev: Flat = { x: bx, z: bz, r: 0, h: 0 };
    for (const t of [...towns].sort((p, q) => Math.hypot(p.x - bx, p.z - bz) - Math.hypot(q.x - bx, q.z - bz))) {
      const r = findRoad(m, [prev.x, prev.z], [t.x, t.z]);
      if (r) { stroke(r, 7); span(r); }
      prev = t;
    }
    for (const f of m.flats.filter((q) => !q.town && (q.x !== bx || q.z !== bz) && q.r < 90)) {
      const near = [...towns, prev].sort((p, q) => Math.hypot(p.x - f.x, p.z - f.z) - Math.hypot(q.x - f.x, q.z - f.z))[0];
      const r = findRoad(m, [near.x, near.z], [f.x, f.z]);
      if (r) { stroke(r, 4.5, 150); span(r); }
    }
  }

  // Ekili alanlar: ovada, eğimin az olduğu yerde, birbirine komşu parseller.
  if (m.id === 'vadi' || m.id === 'ada') {
    const c = Math.cos(0.35), s = Math.sin(0.35);
    for (let i = -22; i < 22; i++) for (let j = -26; j < 26; j++) {
      const u = i * 78 + (j % 2) * 30, v = j * 54, x = u * c - v * s, z = u * s + v * c, y = m.height(x, z);
      if (y < 7 || y > (m.id === 'vadi' ? 46 : 30) || rnd() < 0.2) continue;
      if (Math.max(Math.abs(m.height(x + 34, z) - y), Math.abs(m.height(x, z + 24) - y), Math.abs(m.height(x - 34, z) - y)) > 8) continue;
      if (m.flats.some((f) => Math.hypot(x - f.x, z - f.z) < f.r * (f.town ? 0.98 : 1.15))) continue;
      const v8 = 40 + Math.floor(rnd() * 5) * 48;
      field.save();
      field.translate(x, z);
      field.rotate(0.35);
      field.fillStyle = `rgb(${v8},${v8},${v8})`;
      field.fillRect(-37.5, -25.5, 75, 51);
      field.restore();
    }
  }

  for (const t of towns) {
    const rot = t.x * 0.013, c = Math.cos(rot), s = Math.sin(rot), R = t.r * 0.88, pitch = 56;
    const W = (u: number, v: number): P => [t.x + u * c - v * s, t.z + u * s + v * c];
    town.fillStyle = 'rgba(255,255,255,.34)';
    for (const q of [1, 0.92, 0.8]) { town.beginPath(); town.arc(t.x, t.z, R * q, 0, 7); town.fill(); }
    const lines = Math.floor(R / pitch);
    for (let i = -lines; i <= lines; i++) {
      const e = Math.sqrt(R * R - (i * pitch) ** 2);
      stroke([W(i * pitch, -e), W(i * pitch, e)], i ? 7 : 9.5);
      stroke([W(-e, i * pitch), W(e, i * pitch)], i ? 7 : 9.5);
      for (let q = -e; q < e; q += 13) if (rnd() < 0.42) {
        const side = rnd() < 0.5 ? -2.6 : 2.6;
        const v = rnd() < 0.5;
        const [x, z] = v ? W(i * pitch + side, q) : W(q, i * pitch + side);
        cars.push({ x, z, rot: -rot + (v ? 0 : Math.PI / 2) });
      }
    }
    for (let i = -lines - 1; i <= lines; i++) for (let j = -lines - 1; j <= lines; j++) for (const [ou, ov] of [[15, 15], [41, 15], [15, 41], [41, 41]]) {
      const u = i * pitch + ou, v = j * pitch + ov, rr = Math.hypot(u, v);
      if (rr > R - 10 || rnd() < 0.13) continue;
      const [x, z] = W(u + (rnd() - 0.5) * 4, v + (rnd() - 0.5) * 4), y = m.height(x, z);
      if (y < 5) continue;
      const mid = 1 - rr / R, tall = m.id === 'vadi' && rnd() < 0.18 + mid * 0.75;
      const broken = m.id === 'vadi' && rnd() < 0.17;
      const w = 10.5 + rnd() * 6, d = 10.5 + rnd() * 6;
      const h = tall ? 3.2 * (3 + Math.floor(rnd() * (2 + mid * 5))) : m.id === 'kanyon' ? 3.4 + rnd() * 5 : 4.6 + Math.floor(rnd() * 2) * 2.9;
      buildings.push({ x, z, y, w, d, h: broken ? Math.max(3, h * 0.35) : h, rot: -rot + (rnd() < 0.5 ? Math.PI / 2 : 0), kind: broken ? 'yikik' : tall || m.id === 'kanyon' ? 'blok' : 'ev', tint: rnd(), roof: Math.floor(rnd() * 4) });
    }
  }

  const rd = road.getImageData(0, 0, N, N).data, tn = town.getImageData(0, 0, N, N).data, fd = field.getImageData(0, 0, N, N).data;
  const mask = new Uint8Array(N * N * 4), depth = new Uint8Array(N * N);
  // Orman ve derinlik düşük çözünürlükte hesaplanıp yumuşatılır; tek tek piksel için yükseklik sormak pahalı.
  const G = 257, gw = AREA / (G - 1), forest = new Float32Array(G * G), hs = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) hs[j * G + i] = m.height(i * gw - AREA / 2, j * gw - AREA / 2);
  const [lo, hi] = m.id === 'kutup' ? [16, 190] : m.id === 'kanyon' ? [6, 40] : m.id === 'ada' ? [6, 90] : [9, 210];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const y = hs[j * G + i], x = i * gw - AREA / 2, z = j * gw - AREA / 2;
    const slope = Math.hypot(hs[j * G + Math.min(G - 1, i + 1)] - y, hs[Math.min(G - 1, j + 1) * G + i] - y) / gw;
    const n = fbm(x / 260 + 20, z / 260 + 4);
    let f = smooth(0.36, 0.5, n + Math.min(0.12, y / 900)) * smooth(lo - 3, lo + 4, y) * (1 - smooth(hi - 45, hi, y)) * (1 - smooth(0.85, 1.3, slope));
    if (m.id === 'kanyon') f *= 0.35;
    for (const t of m.flats) f *= smooth(t.r * 0.9, t.r * 1.25, Math.hypot(x - t.x, z - t.z));
    forest[j * G + i] = f;
  }
  const bil = (a: Float32Array, u: number, v: number) => {
    const i = Math.min(G - 2, Math.floor(u)), j = Math.min(G - 2, Math.floor(v)), x = u - i, y = v - j, o = j * G + i;
    return (a[o] * (1 - x) + a[o + 1] * x) * (1 - y) + (a[o + G] * (1 - x) + a[o + G + 1] * x) * y;
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = j * N + i, u = (i / N) * (G - 1), v = (j / N) * (G - 1), y = bil(hs, u, v), fl = fd[o * 4];
    mask[o * 4] = rd[o * 4];
    mask[o * 4 + 1] = fl > 10 || rd[o * 4] > 60 ? 0 : bil(forest, u, v) * 255;
    mask[o * 4 + 2] = tn[o * 4];
    mask[o * 4 + 3] = y < 6 ? 0 : fl;
    depth[o] = Math.min(255, Math.max(0, -y * 12.75));
  }
  const at: Layout['at'] = (x, z, ch) => {
    const i = Math.floor((x + AREA / 2) * k), j = Math.floor((z + AREA / 2) * k);
    return i < 0 || j < 0 || i >= N || j >= N ? 0 : mask[(j * N + i) * 4 + ch] / 255;
  };
  return { mask, depth, buildings, cars, bridges, at };
}
