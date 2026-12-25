import { TriangleAlert } from 'lucide-react';
import { sim, useSimTick, useStore } from '../state/store';
import { METERS_PER_UNIT } from '../sim/config';

/** Çarpışma riski: kırmızı kenar nabzı ve ilgili çifte odaklanan bant. */
export function AlertBanner() {
  useSimTick();
  const select = useStore((s) => s.select);
  const placing = useStore((s) => s.placing);
  const risk = sim.criticalAlert;
  const lead = risk && sim.get(risk.a);
  const other = risk && sim.get(risk.b);
  const verb = (s: number) => (s > 0 ? 'tırmanıyor' : s < 0 ? 'alçalıyor' : 'seviyesini koruyor');
  return (
    <>
      <div className="risk-pulse" data-on={!!risk} />
      <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex flex-col items-center gap-2 px-3 max-md:top-24" aria-live="assertive">
        {risk && lead && other && (
          <button className="pointer-events-auto flex items-center gap-3 rounded-[3px] bg-[#a3162a] px-4 py-2 text-left text-white hover:bg-[#bb1d33]" onClick={() => select(risk.a)}>
            <TriangleAlert size={22} />
            <span>
              <span className="block font-semibold">
                Çarpışma riski: <span className="font-data text-[13px]">{risk.a}</span> ile <span className="font-data text-[13px]">{risk.b}</span>,{' '}
                {Math.round((risk.distance * METERS_PER_UNIT) / 10) * 10} m
              </span>
              <span className="block text-[13px] text-white/90">
                {risk.a} {verb(lead.raSense)}, {risk.b} {verb(other.raSense)}
              </span>
            </span>
          </button>
        )}
        {placing && (
          <p className="rounded-[3px] bg-ok px-3 py-1.5 font-medium text-paper-ink">
            Noktayı bırakmak için araziye ya da radara tıklayın. Vazgeçmek için Esc.
          </p>
        )}
      </div>
    </>
  );
}
