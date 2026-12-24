import { sim, useSimTick, useStore } from '../state/store';
import type { LogLevel } from '../types';
import { clock } from './format';

const TONE: Record<LogLevel, string> = {
  info: 'text-ink/85',
  ok: 'text-ok',
  warn: 'text-caution',
  alert: 'text-[#ff8f97] font-medium',
};

export function EventLog() {
  useSimTick();
  const select = useStore((s) => s.select);
  return (
    <section className="panel flex min-h-0 flex-1 flex-col" aria-label="Olay akışı">
      <h2 className="border-b border-rule px-3 py-1.5 font-medium">Olay akışı</h2>
      <ol className="thin-scroll min-h-0 flex-1 overflow-y-auto py-1 text-[13px] leading-[18px]">
        {sim.log.map((l) => {
          const body = (
            <>
              <time className="shrink-0 font-data text-[11px] text-dim">{clock(l.time).slice(3)}</time>
              <span className={TONE[l.level]}>{l.text}</span>
            </>
          );
          return (
            <li key={l.id} className="log-row">
              {l.aircraftId ? (
                <button className="flex w-full gap-2 px-3 py-0.5 text-left hover:bg-raise" onClick={() => select(l.aircraftId!)}>{body}</button>
              ) : (
                <div className="flex gap-2 px-3 py-0.5">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
