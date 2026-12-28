import { useRef } from 'react';
import { sim, useSimTick, useStore } from '../state/store';

/** Rüzgar gülü: kadranı sürükleyerek yön, kaydırıcıyla hız. */
export function WindControl() {
  useSimTick();
  const setWind = useStore((s) => s.setWind);
  const { speed, from } = sim.wind;
  const dial = useRef<SVGSVGElement>(null);

  const aim = (e: React.PointerEvent) => {
    const r = dial.current!.getBoundingClientRect();
    const a = Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2));
    setWind(speed, (Math.round((a * 180) / Math.PI / 5) * 5 + 360) % 360);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    setWind(speed, (from + d + 360) % 360);
  };

  return (
    <section className="panel flex items-center gap-3 px-3 py-2" aria-label="Rüzgar">
      <svg
        ref={dial}
        viewBox="-30 -30 60 60"
        className="size-16 shrink-0 cursor-grab touch-none rounded-full active:cursor-grabbing"
        role="slider"
        tabIndex={0}
        aria-label="Rüzgar yönü"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={from}
        aria-valuetext={`${from} derece`}
        onKeyDown={onKey}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); aim(e); }}
        onPointerMove={(e) => e.buttons === 1 && aim(e)}
      >
        <circle r="28" fill="var(--color-well)" stroke="var(--color-rule)" strokeWidth="1.5" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} y1={-27} y2={i % 3 ? -24 : -21} stroke="var(--color-dim)" transform={`rotate(${i * 30})`} />
        ))}
        <g transform={`rotate(${from})`}>
          <line y1={-23} y2={14} stroke="var(--color-paper)" strokeWidth={1.4 + speed / 24} />
          <path d="M0 21l-6-10h12z" fill="var(--color-paper)" />
        </g>
      </svg>
      <div className="min-w-0 flex-1">
        <p className="flex justify-between">
          <span className="font-medium">Rüzgar</span>
          <span className="font-data text-[13px]">{String(from).padStart(3, '0')}° / {speed} kt</span>
        </p>
        <input type="range" aria-label="Rüzgar hızı" className="slider mt-1 w-full" min={0} max={60} value={speed} onChange={(e) => setWind(+e.target.value, from)} />
      </div>
    </section>
  );
}
