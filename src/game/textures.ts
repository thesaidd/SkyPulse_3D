/** Kodla üretilen dokular. Dışarıdan görsel dosyası kullanılmaz. */
import * as THREE from 'three';
import { mulberry32 } from '../sim/math';

const canvas = (w: number, h = w) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const;
};

/** Kenarları birleşen katmanlı gürültü. */
function tileNoise(n: number, cells: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(n * n), rnd = mulberry32(seed);
  let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.5) {
    const g = new Float32Array(cells * cells).map(() => rnd());
    total += amp;
    for (let y = 0; y < n; y++) {
      const fy = (y / n) * cells, iy = Math.floor(fy), ty = fy - iy, v = ty * ty * (3 - 2 * ty);
      const r0 = iy * cells, r1 = ((iy + 1) % cells) * cells;
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * cells, ix = Math.floor(fx), tx = fx - ix, u = tx * tx * (3 - 2 * tx), jx = (ix + 1) % cells;
        const a = g[r0 + ix] + (g[r0 + jx] - g[r0 + ix]) * u, b = g[r1 + ix] + (g[r1 + jx] - g[r1 + ix]) * u;
        out[y * n + x] += (a + (b - a) * v) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const finish = <T extends THREE.Texture>(t: T, srgb = false, repeat = true): T => {
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

/** R: geniş, G: orta, B: ince gürültü, A: çatlak/sırt. Normal: ince kabartı. */
export function noiseSet(): { noise: THREE.DataTexture; normal: THREE.DataTexture } {
  const n = 256;
  const a = tileNoise(n, 4, 6, 3), b = tileNoise(n, 8, 5, 7), c = tileNoise(n, 32, 3, 11), d = tileNoise(n, 6, 5, 19);
  const px = new Uint8Array(n * n * 4), nm = new Uint8Array(n * n * 4);
  const stretch = (v: number) => Math.min(255, Math.max(0, ((v - 0.5) * 1.9 + 0.5) * 255));
  const h = new Float32Array(n * n).map((_, i) => b[i] * 0.7 + c[i] * 0.5);
  for (let i = 0; i < n * n; i++) {
    px.set([stretch(a[i]), stretch(b[i]), stretch(c[i]), Math.pow(1 - Math.abs(d[i] * 2 - 1), 3) * 255], i * 4);
    const x = i % n, y = (i / n) | 0;
    const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)], dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
    nm.set([Math.min(255, Math.max(0, 128 - dx * 900)), Math.min(255, Math.max(0, 128 - dy * 900)), 255, 255], i * 4);
  }
  return { noise: finish(new THREE.DataTexture(px, n, n)), normal: finish(new THREE.DataTexture(nm, n, n)) };
}

/** Saydam kenarların rengi yapraktan taşmasın diye renk tüm yüzeye yayılır. */
function cutout(c: HTMLCanvasElement, rgb: [number, number, number]): THREE.DataTexture {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  const out = new Uint8Array(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    for (let k = 0; k < 3; k++) out[i + k] = d[i + k] * a + rgb[k] * (1 - a);
    out[i + 3] = d[i + 3];
  }
  const t = new THREE.DataTexture(out, c.width, c.height);
  t.flipY = true;
  return finish(t, true);
}

/** Çam eteği: dalların uçları aşağıya sarkar, alt kenar saçaklıdır. */
export function needleTexture(snow: boolean): THREE.DataTexture {
  const n = 256, [c, g] = canvas(n), rnd = mulberry32(5);
  const grad = g.createLinearGradient(0, 0, 0, n);
  grad.addColorStop(0, '#5f6d57');
  grad.addColorStop(1, '#8c9c7c');
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n * 0.5);
  for (let b = 0; b < 30; b++) {
    const x = (b / 30) * n + rnd() * 8, len = n * (0.72 + rnd() * 0.27);
    for (let y = n * 0.2; y < len; y += 2.4) {
      const w = 3 + 15 * Math.pow((len - y) / len, 0.75) + rnd() * 5;
      const l = 82 + rnd() * 74 + (y / n) * 34;
      g.strokeStyle = snow && rnd() < 0.42 ? `rgb(${l + 104},${l + 110},${l + 118})` : `rgb(${l * 0.94},${l * 1.08},${l * 0.84})`;
      g.lineWidth = 1.5;
      for (const s of [-1, 1]) for (const o of [0, n, -n]) {
        g.beginPath(); g.moveTo(x + o, y - 5); g.lineTo(x + o + s * w, y + 6 + rnd() * 6); g.stroke();
      }
    }
  }
  return cutout(c, snow ? [150, 160, 162] : [112, 126, 98]);
}

/** Yapraklı ağaç tacı: üst üste yaprak kümeleri, arada boşluk. */
export function leafTexture(): THREE.DataTexture {
  const n = 256, [c, g] = canvas(n), rnd = mulberry32(9);
  for (let i = 0; i < 1150; i++) {
    const l = 74 + (i / 1150) * 92 + rnd() * 34;
    g.fillStyle = `rgb(${l * 0.98},${l * 1.1},${l * 0.78})`;
    const x = rnd() * n, y = rnd() * n, r = 3 + rnd() * 6;
    for (const ox of [0, n, -n]) for (const oy of [0, n, -n]) {
      if (x + ox < -9 || x + ox > n + 9 || y + oy < -9 || y + oy > n + 9) continue;
      g.beginPath(); g.ellipse(x + ox, y + oy, r, r * 0.55, rnd() * 3, 0, 7); g.fill();
    }
  }
  return cutout(c, [118, 134, 94]);
}

/** Cephe: 4 × 4 pencere. Renk örnek başına boyanır, koyu camlar korunur. */
export function facadeTexture(kind: 'apartman' | 'kerpic' | 'ahsap'): THREE.CanvasTexture {
  const n = 256, [c, g] = canvas(n), rnd = mulberry32(kind.length * 7), q = n / 4;
  g.fillStyle = '#e4e1da';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '60,50,40' : '255,255,255'},${rnd() * 0.07})`;
    g.fillRect(rnd() * n, rnd() * n, 2 + rnd() * 7, 3 + rnd() * 24);
  }
  if (kind === 'ahsap') for (let y = 0; y < n; y += 7) { g.fillStyle = 'rgba(30,20,15,.28)'; g.fillRect(0, y, n, 1.4); }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = i * q, y = j * q;
    if (kind === 'kerpic' && rnd() < 0.45) continue;
    const w = q * (kind === 'kerpic' ? 0.26 : 0.46), h = q * (kind === 'kerpic' ? 0.4 : 0.5), wx = x + (q - w) / 2, wy = y + q * 0.2;
    g.fillStyle = kind === 'kerpic' ? '#6e5540' : '#f6f4ee';
    g.fillRect(wx - 3, wy - 3, w + 6, h + 6);
    const v = 26 + rnd() * 26, gr = g.createLinearGradient(0, wy, 0, wy + h);
    gr.addColorStop(0, `rgb(${v + 22},${v + 34},${v + 46})`);
    gr.addColorStop(1, `rgb(${v},${v + 5},${v + 11})`);
    g.fillStyle = gr;
    g.fillRect(wx, wy, w, h);
    if (rnd() < 0.35) { g.fillStyle = 'rgba(205,196,180,.75)'; g.fillRect(wx, wy, w, h * (0.25 + rnd() * 0.5)); }
    g.fillStyle = kind === 'kerpic' ? '#5b4534' : '#f0eee8';
    g.fillRect(wx + w / 2 - 1, wy, 2, h);
    g.fillStyle = 'rgba(40,34,28,.3)';
    g.fillRect(wx - 5, wy + h + 3, w + 10, 3);
    if (kind === 'apartman' && i % 2 === 0) {
      g.fillStyle = 'rgba(45,45,48,.55)';
      for (let b = 0; b < 15; b++) g.fillRect(x + 5 + b * ((q - 10) / 14), y + q * 0.6, 1.3, q * 0.24);
      g.fillRect(x + 4, y + q * 0.59, q - 8, 2.2);
      g.fillStyle = 'rgba(120,116,108,.9)';
      g.fillRect(x + 2, y + q * 0.84, q - 4, 5);
    }
  }
  return finish(new THREE.CanvasTexture(c), true);
}

/** Alaturka kiremit; renk örnek başına boyanır. */
export function roofTexture(): THREE.CanvasTexture {
  const n = 256, [c, g] = canvas(n), rnd = mulberry32(21);
  g.fillStyle = '#c9c4be';
  g.fillRect(0, 0, n, n);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 22; x++) {
    const l = 175 + rnd() * 70, w = n / 22, h = n / 16;
    const gr = g.createLinearGradient(x * w, 0, (x + 1) * w, 0);
    gr.addColorStop(0, `rgb(${l * 0.6},${l * 0.58},${l * 0.56})`);
    gr.addColorStop(0.5, `rgb(${l},${l * 0.98},${l * 0.95})`);
    gr.addColorStop(1, `rgb(${l * 0.6},${l * 0.58},${l * 0.56})`);
    g.fillStyle = gr;
    g.fillRect(x * w, y * h, w, h);
    g.fillStyle = 'rgba(25,18,14,.42)';
    g.fillRect(x * w, y * h + h - 2.6, w, 2.6);
  }
  return finish(new THREE.CanvasTexture(c), true);
}

export function runwayTexture(): THREE.CanvasTexture {
  const w = 256, h = 2048, [c, g] = canvas(w, h), rnd = mulberry32(31);
  g.fillStyle = '#4a4b4c';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const l = 55 + rnd() * 50; g.fillStyle = `rgba(${l},${l},${l},.35)`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 6); }
  for (const y0 of [300, h - 420]) for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(18,18,18,${rnd() * 0.25})`; g.fillRect(w * 0.3 + rnd() * w * 0.4, y0 + rnd() * 120 - 60, 2 + rnd() * 4, 60 + rnd() * 160); }
  g.fillStyle = '#e2e0d8';
  g.fillRect(9, 0, 4, h); g.fillRect(w - 13, 0, 4, h);
  for (let y = 380; y < h - 380; y += 100) g.fillRect(w / 2 - 3, y, 6, 58);
  for (const y0 of [40, h - 160]) for (let i = 0; i < 8; i++) if (i !== 4) g.fillRect(28 + i * 26 - (i > 4 ? 0 : 0), y0, 13, 120);
  g.font = '800 84px sans-serif';
  g.textAlign = 'center';
  g.fillText('17', w / 2, h - 210);
  g.save(); g.translate(w / 2, 210); g.rotate(Math.PI); g.fillText('35', 0, 0); g.restore();
  return finish(new THREE.CanvasTexture(c), true, false);
}

/** Gövde kaplaması: panel çizgileri, perçin, hafif kir, renk şeridi ve kuyruk numarası. */
export function skinTexture(stripe: string, label: string): THREE.CanvasTexture {
  const n = 1024, [c, g] = canvas(n), rnd = mulberry32(label.length + stripe.length);
  g.fillStyle = '#c3c8cb';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${rnd() < 0.6 ? '50,54,58' : '255,255,255'},${rnd() * 0.05})`; g.fillRect(rnd() * n, rnd() * n, 10 + rnd() * 90, 2 + rnd() * 10); }
  g.strokeStyle = 'rgba(48,54,60,.5)';
  g.lineWidth = 2;
  for (let x = 0; x < n; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, n); g.stroke(); }
  for (let y = 0; y < n; y += 170) { g.beginPath(); g.moveTo(0, y); g.lineTo(n, y); g.stroke(); }
  g.fillStyle = 'rgba(48,54,60,.45)';
  for (let x = 0; x < n; x += 128) for (let y = 6; y < n; y += 16) { g.fillRect(x + 5, y, 2, 2); g.fillRect(x - 7, y, 2, 2); }
  for (let i = 0; i < 9; i++) { g.strokeStyle = 'rgba(48,54,60,.4)'; g.strokeRect(140 + rnd() * 700, 60 + rnd() * 800, 40 + rnd() * 60, 24 + rnd() * 34); }
  return finish(new THREE.CanvasTexture(c), true);
}

export function labelTexture(text: string, color = '#2a3036'): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  g.fillStyle = color;
  g.font = '800 104px "Barlow Semi Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 68);
  return finish(new THREE.CanvasTexture(c), true, false);
}

export function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64);
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Düzensiz kenarlı duman bulutu. */
export function smokeTexture(): THREE.DataTexture {
  const n = 128, a = tileNoise(n, 5, 5, 41), out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, r = Math.hypot(x / n - 0.5, y / n - 0.5) * 2;
    const v = Math.max(0, Math.min(1, (1 - r) * 1.7 - (1 - a[i]) * 0.95 + 0.12)) * Math.max(0, Math.min(1, (1 - r) * 5));
    const l = 150 + a[(y * n + x + 640) % (n * n)] * 105;
    out.set([l, l, l, v * 235], i * 4);
  }
  return finish(new THREE.DataTexture(out, n, n), false, false);
}
