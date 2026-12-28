import { useEffect, useRef, useState } from 'react';
import { sim, useSimTick, useStore } from '../state/store';
import { compass, feet, groundKnots, num } from './format';

const DEG = 180 / Math.PI;
const COLOR = '#a8ffdc';

/** Kokpit görünümünde ufka oturan yunuslama merdiveni. */
export function CockpitHud() {
  useSimTick();
  const id = useStore((s) => s.selectedId);
  const ladder = useRef<SVGGElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const focal = size.h / 2 / Math.tan((74 / 2 / 180) * Math.PI);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const ac = sim.get(useStore.getState().selectedId);
      if (!ac || !ladder.current) return;
      const pitch = ac.pitch * 0.75 - 0.13;
      ladder.current.setAttribute('transform', `rotate(${-ac.roll * 0.8 * DEG}) translate(0 ${Math.tan(pitch) * focal})`);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [focal]);

  const ac = sim.get(id);
  if (!ac) return null;
  const k = Math.min(1, size.w / 900);
  return (
    <svg className="pointer-events-none absolute inset-0 size-full font-data" viewBox={`${-size.w / 2} ${-size.h / 2} ${size.w} ${size.h}`} style={{ color: COLOR }} aria-hidden>
      <defs>
        <clipPath id="hud-clip"><rect x={-190 * k} y={-150} width={380 * k} height={300} /></clipPath>
      </defs>
      <g clipPath="url(#hud-clip)" stroke="currentColor" strokeWidth={1.4} opacity={0.85}>
        <g ref={ladder}>
          <path d={`M${-185 * k} 0H${-36 * k}M${36 * k} 0H${185 * k}`} />
          {[-20, -15, -10, -5, 5, 10, 15, 20].map((d) => {
            const y = -Math.tan(d / DEG) * focal;
            return (
              <g key={d}>
                <path d={`M${-92 * k} ${y}H${-40 * k}M${40 * k} ${y}H${92 * k}`} strokeDasharray={d < 0 ? '7 5' : undefined} />
                <text x={98 * k} y={y + 4} fontSize={11} fill="currentColor" stroke="none">{d}</text>
              </g>
            );
          })}
        </g>
      </g>
      <path d="M-26 0H-10L0 9L10 0H26" fill="none" stroke="currentColor" strokeWidth={2.2} />
      <g fill="currentColor" fontSize={19} style={{ paintOrder: 'stroke', stroke: 'rgba(0,10,14,.65)', strokeWidth: 3 }}>
        <text x={-205 * k} y={6} textAnchor="end">{groundKnots(ac)}</text>
        <text x={-205 * k} y={23} textAnchor="end" fontSize={12} className="font-sans">kt</text>
        <text x={205 * k} y={6}>{num(feet(ac.pos.y))}</text>
        <text x={205 * k} y={23} fontSize={12} className="font-sans">ft</text>
        <text y={-162} textAnchor="middle">{compass(ac)}°</text>
        <text y={174} textAnchor="middle" fontSize={14}>{ac.id}</text>
      </g>
    </svg>
  );
}
