import { useEffect, useRef } from 'react';
import { sim, sweepPhase, useStore } from '../state/store';
import { AIRFIELD, CITY, NFZ, WORLD_HALF } from '../sim/config';
import { legPoints } from '../sim/navigation';
import { isWater } from '../sim/terrain';
import { TAU } from '../sim/math';
import { ALERT_COLOR, ROLE_COLOR } from '../scene/themes';

const SIZE = 232;
const R = SIZE / 2 - 3;
const RANGE = 1280;
const C = SIZE / 2;
/** Ekran kuleye değil sahanın merkezine oturur; tarama kuleden başlar. */
const toPx = (x: number, z: number) => [C + (x / RANGE) * R, C + (z / RANGE) * R] as const;

function drawBackdrop(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE * 2;
  const g = cv.getContext('2d')!;
  g.scale(2, 2);
  g.beginPath();
  g.arc(C, C, R, 0, TAU);
  g.fillStyle = '#051019';
  g.fill();
  g.clip();
  g.fillStyle = '#0b2536';
  for (let i = 0; i < SIZE; i += 2) {
    for (let j = 0; j < SIZE; j += 2) {
      if (isWater(((i - C) / R) * RANGE, ((j - C) / R) * RANGE)) g.fillRect(i, j, 2, 2);
    }
  }
  g.strokeStyle = 'rgba(88,160,184,0.28)';
  g.lineWidth = 1;
  for (const k of [0.25, 0.5, 0.75]) {
    g.beginPath();
    g.arc(C, C, R * k, 0, TAU);
    g.stroke();
  }
  const [cx, cy] = toPx(CITY.x, CITY.z);
  g.fillStyle = 'rgba(230,145,58,0.13)';
  g.beginPath();
  g.arc(cx, cy, (CITY.radius / RANGE) * R, 0, TAU);
  g.fill();
  const [nx, ny] = toPx(NFZ.x, NFZ.z);
  g.beginPath();
  g.arc(nx, ny, (NFZ.radius / RANGE) * R, 0, TAU);
  g.fillStyle = 'rgba(255,60,70,0.2)';
  g.strokeStyle = '#ff5a63';
  g.fill();
  g.stroke();
  const [ax, ay] = toPx(AIRFIELD.thresholdX, AIRFIELD.runwayZ);
  const [bx] = toPx(AIRFIELD.runwayEndX, AIRFIELD.runwayZ);
  g.strokeStyle = '#dfe9ee';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(bx, ay);
  g.stroke();
  g.setLineDash([3, 4]);
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(223,233,238,0.4)';
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(toPx(-1200, 0)[0], ay);
  g.stroke();
  return cv;
}

/** PPI radar ekranı: tarama ışını geçtiğinde parlayıp sönen hedefler. */
export function RadarScope() {
  const ref = useRef<HTMLCanvasElement>(null);
  const placing = useStore((s) => s.placing);

  useEffect(() => {
    const cv = ref.current!;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = cv.height = SIZE * ratio;
    const g = cv.getContext('2d')!;
    const back = drawBackdrop();
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { selectedId } = useStore.getState();
      const sweep = sweepPhase() * TAU;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, SIZE, SIZE);
      g.drawImage(back, 0, 0, SIZE, SIZE);
      g.save();
      g.beginPath();
      g.arc(C, C, R, 0, TAU);
      g.clip();
      const grad = g.createConicGradient(sweep - Math.PI / 2, C, C);
      grad.addColorStop(0, 'rgba(98,200,255,0)');
      grad.addColorStop(0.78, 'rgba(98,200,255,0)');
      grad.addColorStop(1, 'rgba(98,200,255,0.3)');
      g.fillStyle = grad;
      g.fillRect(0, 0, SIZE, SIZE);

      const sel = sim.get(selectedId);
      if (sel && (sel.phase === 'enroute' || sel.phase === 'loiter')) {
        g.strokeStyle = 'rgba(232,238,240,0.75)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(...toPx(sel.pos.x, sel.pos.z));
        let p = { x: sel.pos.x, z: sel.pos.z };
        for (const w of sel.waypoints.slice(0, 5)) {
          for (const q of legPoints(p.x, p.z, w.x, w.z)) g.lineTo(...toPx(q.x, q.z));
          p = w;
        }
        g.stroke();
      }
      for (const m of sim.missions) {
        if (m.state !== 'enroute' && m.state !== 'onStation') continue;
        const [x, y] = toPx(m.x, m.z);
        g.strokeStyle = '#7dffcf';
        g.strokeRect(x - 3.5, y - 3.5, 7, 7);
      }

      for (const ac of sim.fleet) {
        const [x, y] = toPx(ac.pos.x, ac.pos.z);
        const angle = Math.atan2(x - C, -(y - C));
        const age = ((((sweep - angle) % TAU) + TAU) % TAU) / TAU;
        const hot = ac.emergency || ac.alert === 'resolution';
        g.globalAlpha = ac.id === selectedId || hot ? 1 : 0.42 + 0.58 * (1 - age) ** 2;
        g.fillStyle = hot ? ALERT_COLOR : ROLE_COLOR[ac.role];
        g.strokeStyle = g.fillStyle;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (ac.vel.x * 14 * R) / RANGE, y + (ac.vel.z * 14 * R) / RANGE);
        g.stroke();
        g.fillRect(x - 2, y - 2, 4, 4);
        if (ac.id === selectedId) {
          g.strokeStyle = '#e8eef0';
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(x, y, 7, 0, TAU);
          g.stroke();
        }
      }
      g.restore();
      g.strokeStyle = '#2b566f';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(C, C, R, 0, TAU);
      g.stroke();
      g.fillStyle = '#b9ced9';
      g.font = '600 12px "Barlow Semi Condensed", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('K', C, 13);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - b.left) / b.width) * SIZE;
    const py = ((e.clientY - b.top) / b.height) * SIZE;
    const x = ((px - C) / R) * RANGE;
    const z = ((py - C) / R) * RANGE;
    const s = useStore.getState();
    if (s.placing) {
      if (Math.max(Math.abs(x), Math.abs(z)) <= WORLD_HALF * 1.2) s.placeWaypoint(x, z);
      return;
    }
    const near = sim.fleet
      .map((a) => ({ a, d: Math.hypot(...([toPx(a.pos.x, a.pos.z)[0] - px, toPx(a.pos.x, a.pos.z)[1] - py] as [number, number])) }))
      .sort((p, q) => p.d - q.d)[0];
    if (near && near.d < 14) s.select(near.a.id);
  };

  return (
    <canvas
      ref={ref}
      onClick={onClick}
      aria-label="Radar ekranı"
      title={placing ? 'Noktayı bırakmak için tıklayın' : 'Seçmek için hedefe tıklayın'}
      className={`pointer-events-auto aspect-square w-[232px] shrink-0 rounded-full ${placing ? 'cursor-crosshair' : 'cursor-pointer'}`}
    />
  );
}
