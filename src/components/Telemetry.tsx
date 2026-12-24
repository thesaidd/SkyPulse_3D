import { CornerDownLeft, MapPinPlus, X } from 'lucide-react';
import { sim, useSimTick, useStore } from '../state/store';
import { ALT_RANGE } from '../sim/config';
import { ROLE_LABEL, ROLE_VAR, airKnots, compass, endurance, feet, fpm, groundKnots, num, status } from './format';
import { headingDegrees } from '../sim/flight';

const CARDINAL: Record<number, string> = { 0: 'K', 90: 'D', 180: 'G', 270: 'B' };

/** Kayan pusula bandı. */
function HeadingTape({ deg }: { deg: number }) {
  const px = 2.6;
  const ticks = [];
  for (let d = Math.ceil((deg - 60) / 10) * 10; d <= deg + 60; d += 10) {
    const n = ((d % 360) + 360) % 360;
    const x = 140 + (d - deg) * px;
    ticks.push(
      <g key={d} transform={`translate(${x} 0)`}>
        <line y1={0} y2={n % 30 === 0 ? 8 : 5} stroke="currentColor" />
        {n % 30 === 0 && (
          <text y={21} textAnchor="middle" fontSize={12} fill="currentColor" className={n in CARDINAL ? 'font-bold' : ''}>
            {CARDINAL[n] ?? n / 10}
          </text>
        )}
      </g>,
    );
  }
  return (
    <svg viewBox="0 0 280 26" className="w-full font-data text-dim" aria-hidden>
      {ticks}
      <path d="M140 0l-5 -0h10z M140 9l-5-9h10z" fill="var(--color-paper)" />
    </svg>
  );
}

function Reading({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <dt className="text-[13px] text-dim">{label}</dt>
      <dd className="font-data text-[21px] leading-6">
        {value}
        <span className="ml-1 font-sans text-[13px] text-dim">{unit}</span>
      </dd>
    </div>
  );
}

export function Telemetry() {
  useSimTick();
  const { selectedId, select, placing, setPlacing, placeAlt, setPlaceAlt } = useStore();
  const ac = sim.get(selectedId);
  if (!ac) {
    return (
      <section className="panel p-3 text-dim" aria-label="Telemetri">
        <p>Telemetriyi açmak için sahnede, radarda ya da şeritlerde bir araca tıklayın.</p>
      </section>
    );
  }
  const mission = sim.missions.find((m) => m.id === ac.missionId);
  const low = ac.fuel < 20;
  const vs = fpm(ac);
  return (
    <section className="panel overflow-hidden" aria-label={`${ac.id} telemetrisi`}>
      <header className="flex items-start justify-between bg-paper py-2 pr-1 pl-3 text-paper-ink" style={{ boxShadow: `inset 5px 0 0 ${ROLE_VAR[ac.role]}` }}>
        <div>
          <h2 className="font-data text-[22px] leading-7 font-bold">{ac.id}</h2>
          <p className="text-[13px]">{ac.model}, {ROLE_LABEL[ac.role].toLocaleLowerCase('tr')}</p>
        </div>
        <div className="flex items-start gap-1">
          <p className="pt-1 text-right text-[13px]">
            Kod <span className="font-data">{ac.squawk}</span>
          </p>
          <button className="grid size-8 place-items-center rounded-[3px] hover:bg-black/10" aria-label="Seçimi bırak" onClick={() => select(null)}>
            <X size={17} />
          </button>
        </div>
      </header>

      <div className="space-y-3 p-3">
        <p className={ac.emergency || ac.alert === 'resolution' ? 'font-medium text-[#ff8f97]' : 'font-medium'}>
          {status(ac)}
          {mission && <span className="block font-normal text-ok">{mission.title}</span>}
        </p>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          <Reading label="Yer hızı" value={String(groundKnots(ac))} unit="kt" />
          <Reading label="İrtifa" value={num(feet(ac.pos.y))} unit="ft" />
          <Reading label="Hava hızı" value={String(airKnots(ac))} unit="kt" />
          <Reading label="Dikey hız" value={`${vs > 0 ? '+' : vs < 0 ? '−' : ''}${num(Math.abs(vs))}`} unit="ft/dk" />
        </dl>

        <div>
          <p className="flex justify-between">
            <span className="text-[13px] text-dim">İstikamet</span>
            <span className="font-data">{compass(ac)}°</span>
          </p>
          <HeadingTape deg={headingDegrees(ac)} />
        </div>

        <div>
          <p className="flex justify-between text-[13px]">
            <span className="text-dim">{ac.electric ? 'Batarya' : 'Yakıt'}</span>
            <span><span className="font-data">%{Math.round(ac.fuel)}</span>, {endurance(ac)} kaldı</span>
          </p>
          <div className="mt-1 h-1.5 bg-rule">
            <div className={`h-full ${low ? 'bg-alert' : 'bg-paper'}`} style={{ width: `${ac.fuel}%` }} />
          </div>
        </div>

        <div>
          <h3 className="mb-1 text-[13px] text-dim">Rota</h3>
          <ol className="flex flex-wrap gap-1">
            {ac.waypoints.slice(0, 5).map((w, i) => (
              <li key={w.id} className={`flex h-7 items-center rounded-[2px] pl-2 ${i === 0 ? 'bg-paper text-paper-ink' : 'bg-raise'}`}>
                <span className="font-data text-[12px]">{w.name === 'TATBİKAT' ? <span className="font-sans">Tatbikat</span> : w.name}</span>
                <button className="grid h-7 w-6 place-items-center opacity-60 hover:opacity-100" aria-label={`${w.name} noktasını çıkar`} onClick={() => sim.removeWaypoint(ac.id, w.id)}>
                  <X size={12} />
                </button>
              </li>
            ))}
          </ol>
        </div>

        <label className="flex items-center gap-2 text-[13px]">
          <span className="text-dim">Nokta irtifası</span>
          <input type="range" className="slider min-w-0 flex-1" min={ALT_RANGE.min} max={ALT_RANGE.max} value={placeAlt} onChange={(e) => setPlaceAlt(+e.target.value)} />
          <span className="w-14 text-right font-data">{num(feet(placeAlt))}</span>
        </label>
        <div className="flex gap-2">
          <button className={`action flex-1 ${placing ? '!bg-ok !text-paper-ink' : ''}`} disabled={!!ac.emergency} onClick={() => setPlacing(!placing)}>
            <MapPinPlus size={16} />
            {placing ? 'Vazgeç' : 'Nokta ekle'}
          </button>
          <button className="action flex-1" disabled={!sim.canReturn(ac)} onClick={() => sim.returnToBase(ac.id)}>
            <CornerDownLeft size={16} />
            Üsse çağır
          </button>
        </div>
      </div>
    </section>
  );
}
