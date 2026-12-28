import { sim, useSimTick, useStore } from '../state/store';
import type { Role } from '../types';
import { ROLE_LABEL, ROLE_VAR, flightLevel, groundKnots, status } from './format';

const ROLES: Role[] = ['patrol', 'cargo', 'recon'];

/** Uçuş şeridi rafı: kuledeki kağıt şeritlerin canlı karşılığı. */
export function StripBay() {
  useSimTick();
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  return (
    <nav aria-label="Uçuş şeritleri" className="thin-scroll -mr-4 min-h-0 space-y-2 overflow-x-hidden overflow-y-auto pr-4">
      {ROLES.map((role) => (
        <section key={role}>
          <h2 className="mb-0.5 pl-1 text-[13px] font-medium [text-shadow:0_1px_4px_#000]" style={{ color: ROLE_VAR[role] }}>
            {ROLE_LABEL[role]}
          </h2>
          <ul className="space-y-0.5">
            {sim.fleet.filter((a) => a.role === role).map((ac) => (
              <li key={ac.id}>
                <button
                  className="strip"
                  style={{ '--edge': ROLE_VAR[role] } as React.CSSProperties}
                  data-state={ac.emergency || ac.alert === 'resolution' ? 'alert' : undefined}
                  aria-pressed={ac.id === selectedId}
                  onClick={() => select(ac.id === selectedId ? null : ac.id)}
                >
                  <span className="font-data text-[13px] font-bold">{ac.id}</span>
                  <span className="font-data text-[12px]" title="Uçuş seviyesi (100 ft)">{flightLevel(ac.pos.y)}</span>
                  <span className="font-data text-[12px]" title="Yer hızı (kt)">{groundKnots(ac)}</span>
                  <span className="truncate text-[13px] opacity-85">{status(ac)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
