import * as THREE from 'three';
import type { Aircraft, Mission } from '../types';
import { FT_PER_UNIT, KT_PER_UPS, NFZ } from '../sim/config';
import { isGrounded } from '../sim/flight';
import { ADVISORY_COLOR, ALERT_COLOR, ROLE_COLOR } from './themes';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [22, -40], [22, 14], [-104, -40], [-104, 14], [22, -74], [-104, -74],
];
const W = 82;
const H = 31;

/** ATC veri etiketleri: çağrı kodu, uçuş seviyesi, dikey eğilim ve hız. */
export class LabelLayer {
  private ctx: CanvasRenderingContext2D;
  private slots = new Map<string, number>();
  private v = new THREE.Vector3();
  /** Son karede çizilen etiketlerin tıklama alanları. */
  private hits: Array<Rect & { id: string; px: number; py: number }> = [];
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number): void {
    const r = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * r);
    this.canvas.height = Math.round(h * r);
    this.ctx.setTransform(r, 0, 0, r, 0, 0);
  }

  private project(x: number, y: number, z: number, cam: THREE.Camera): { x: number; y: number } | null {
    this.v.set(x, y, z).project(cam);
    if (this.v.z > 1 || this.v.z < -1) return null;
    const px = (this.v.x * 0.5 + 0.5) * this.width;
    const py = (-this.v.y * 0.5 + 0.5) * this.height;
    if (px < -60 || px > this.width + 60 || py < -40 || py > this.height + 40) return null;
    return { x: px, y: py };
  }

  private outlined(text: string, x: number, y: number): void {
    this.ctx.strokeStyle = 'rgba(4,12,18,0.75)';
    this.ctx.lineWidth = 3.5;
    this.ctx.lineJoin = 'round';
    this.ctx.strokeText(text, x, y);
    this.ctx.fillText(text, x, y);
  }

  pick(x: number, y: number): string | null {
    let best: string | null = null;
    let bestD = 30;
    for (const h of this.hits) {
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id;
      const d = Math.hypot(h.px - x, h.py - y);
      if (d < bestD) {
        bestD = d;
        best = h.id;
      }
    }
    return best;
  }

  draw(
    fleet: readonly Aircraft[],
    missions: readonly Mission[],
    selected: string | null,
    hovered: string | null,
    hidden: string | null,
    cam: THREE.Camera,
    now: number,
  ): void {
    const g = this.ctx;
    g.clearRect(0, 0, this.width, this.height);
    this.hits = [];
    const taken: Rect[] = [];
    g.textBaseline = 'alphabetic';

    const nfz = this.project(NFZ.x, NFZ.radius + 14, NFZ.z, cam);
    if (nfz) {
      g.font = '500 13px "Barlow Semi Condensed", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#ffa3a6';
      this.outlined('Uçuşa yasak bölge', nfz.x, nfz.y);
    }
    for (const m of missions) {
      if (m.state !== 'enroute' && m.state !== 'onStation') continue;
      const p = this.project(m.x, 96, m.z, cam);
      if (!p) continue;
      g.font = '500 13px "Barlow Semi Condensed", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = 'rgba(150,240,205,0.95)';
      this.outlined(m.title, p.x, p.y - 6);
    }

    g.textAlign = 'left';
    const ordered = [...fleet].sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
    for (const ac of ordered) {
      if (ac.id === hidden) continue;
      const p = this.project(ac.pos.x, ac.pos.y, ac.pos.z, cam);
      if (!p) continue;
      const isSel = ac.id === selected;
      const grounded = isGrounded(ac);
      const blink = Math.floor(now / 260) % 2 === 0;
      const color =
        ac.emergency || ac.alert === 'resolution' ? (blink ? ALERT_COLOR : '#ffb3b8')
        : ac.alert === 'advisory' ? ADVISORY_COLOR
        : ROLE_COLOR[ac.role];

      // Yerdeki araçlarda yalnızca çağrı kodu gösterilir; apronda yığılma olmasın.
      if (grounded && !isSel && ac.id !== hovered) {
        this.hits.push({ id: ac.id, px: p.x, py: p.y, x: p.x, y: p.y, w: 0, h: 0 });
        continue;
      }

      let slot = this.slots.get(ac.id) ?? 0;
      const rect = (i: number): Rect => ({ x: p.x + OFFSETS[i][0], y: p.y + OFFSETS[i][1], w: W, h: H });
      const free = (r: Rect) => !taken.some((t) => r.x < t.x + t.w + 3 && r.x + r.w + 3 > t.x && r.y < t.y + t.h + 3 && r.y + r.h + 3 > t.y);
      if (!free(rect(slot))) {
        const alt = OFFSETS.findIndex((_, i) => free(rect(i)));
        if (alt >= 0) slot = alt;
      }
      this.slots.set(ac.id, slot);
      const r = rect(slot);
      taken.push(r);
      this.hits.push({ id: ac.id, px: p.x, py: p.y, ...r });

      const left = OFFSETS[slot][0] < 0;
      const ax = left ? r.x + W : r.x;
      const ay = r.y + H / 2;
      const len = Math.hypot(ax - p.x, ay - p.y) || 1;
      const mark = isSel ? 13 : 8;
      g.strokeStyle = color;
      g.globalAlpha = isSel || ac.id === hovered ? 1 : 0.62;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p.x + ((ax - p.x) / len) * mark, p.y + ((ay - p.y) / len) * mark);
      g.lineTo(ax, ay);
      g.stroke();
      g.globalAlpha = 1;

      if (isSel || ac.id === hovered) {
        const s = 13;
        g.lineWidth = 1.6;
        g.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          g.moveTo(p.x + sx * s, p.y + sy * (s - 6));
          g.lineTo(p.x + sx * s, p.y + sy * s);
          g.lineTo(p.x + sx * (s - 6), p.y + sy * s);
        }
        g.stroke();
      }

      g.fillStyle = isSel ? '#e8eef0' : 'rgba(5,14,21,0.72)';
      g.fillRect(r.x, r.y, W, H);
      g.fillStyle = color;
      g.fillRect(left ? r.x + W - 2.5 : r.x, r.y, 2.5, H);
      const tx = r.x + 8;
      g.fillStyle = isSel ? '#0a1720' : color;
      g.font = '700 12px B612, sans-serif';
      g.fillText(ac.id, tx, r.y + 13);
      g.fillStyle = isSel ? '#2b3d48' : '#c6d6de';
      g.font = '400 11px B612, sans-serif';
      const fl = String(Math.round((ac.pos.y * FT_PER_UNIT) / 100)).padStart(3, '0');
      const trend = ac.verticalSpeed > 0.7 ? '↑' : ac.verticalSpeed < -0.7 ? '↓' : ' ';
      g.fillText(`${fl}${trend}`, tx, r.y + 26);
      g.fillText(String(Math.round(Math.hypot(ac.vel.x, ac.vel.z) * KT_PER_UPS)).padStart(3, '0'), tx + 42, r.y + 26);
    }
  }
}
