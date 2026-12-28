import { useEffect, useRef, useState } from 'react';
import { List, ScrollText, SlidersHorizontal, SquareActivity } from 'lucide-react';
import { AudioEngine } from './audio/AudioEngine';
import type { SceneEngine } from './scene/SceneEngine';
import { sim, useStore, type MobilePanel } from './state/store';
import { AlertBanner } from './components/AlertBanner';
import { CockpitHud } from './components/CockpitHud';
import { ControlDock } from './components/ControlDock';
import { EventLog } from './components/EventLog';
import { RadarScope } from './components/RadarScope';
import { SceneView } from './components/SceneView';
import { StripBay } from './components/StripBay';
import { Telemetry } from './components/Telemetry';
import { TopBar } from './components/TopBar';
import { WindControl } from './components/WindControl';

const TABS: Array<{ id: MobilePanel; label: string; Icon: typeof List }> = [
  { id: 'fleet', label: 'Araçlar', Icon: List },
  { id: 'telemetry', label: 'Telemetri', Icon: SquareActivity },
  { id: 'log', label: 'Olaylar', Icon: ScrollText },
  { id: 'controls', label: 'Kontrol', Icon: SlidersHorizontal },
];

function useCompact(): boolean {
  const query = '(max-width: 1023px)';
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setCompact(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return compact;
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.matches('input, [role=slider]')) return;
      const s = useStore.getState();
      const key = e.key.toLocaleLowerCase('tr');
      if (key === 'escape') {
        if (s.placing) s.setPlacing(false);
        else if (s.camera !== 'orbit') s.setCamera('orbit');
        else s.select(null);
      } else if (key === 'o') s.setCamera('orbit');
      else if (key === 't') s.setCamera('chase');
      else if (key === 'k') s.setCamera('fpv');
      else if (key === ' ' && !t.matches('button')) {
        e.preventDefault();
        s.togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function useAudioSync(audio: AudioEngine): void {
  useEffect(() => {
    const sync = (s: ReturnType<typeof useStore.getState>) => {
      audio.setEnabled(s.soundOn);
      audio.setVolume(s.volume);
      for (const c of ['ping', 'alert', 'wind'] as const) audio.setChannel(c, s.channels[c]);
      audio.setWind(sim.wind.speed);
    };
    let wind = sim.wind;
    return useStore.subscribe((s, p) => {
      if (s.soundOn !== p.soundOn || s.volume !== p.volume || s.channels !== p.channels || sim.wind !== wind) {
        wind = sim.wind;
        sync(s);
      }
    });
  }, [audio]);
}

export function App() {
  const [audio] = useState(() => new AudioEngine());
  const engine = useRef<SceneEngine | null>(null);
  const compact = useCompact();
  const camera = useStore((s) => s.camera);
  const panel = useStore((s) => s.mobilePanel);
  const setPanel = useStore((s) => s.setMobilePanel);
  useShortcuts();
  useAudioSync(audio);
  const resetView = () => engine.current?.resetView();

  return (
    <main className="relative h-full overflow-hidden">
      <SceneView audio={audio} engineRef={engine} />
      {camera === 'fpv' && <CockpitHud />}
      <AlertBanner />

      <div className="pointer-events-none absolute inset-0 flex flex-col gap-3 p-3">
        <div className="relative z-20"><TopBar /></div>
        {compact ? (
          <div className="mt-auto flex min-h-0 flex-col gap-2">
            {panel !== 'none' && (
              <div className="thin-scroll pointer-events-auto mx-auto flex max-h-[52vh] min-h-0 w-full max-w-md flex-col gap-2 overflow-y-auto">
                {panel === 'fleet' && <div className="panel p-2 pr-6"><StripBay /></div>}
                {panel === 'telemetry' && <Telemetry />}
                {panel === 'log' && <div className="flex h-[42vh] flex-col"><EventLog /></div>}
                {panel === 'controls' && (
                  <div className="flex flex-col items-center gap-2">
                    <RadarScope />
                    <div className="w-full"><WindControl /></div>
                  </div>
                )}
              </div>
            )}
            <ControlDock onResetView={resetView} />
            <div className="panel pointer-events-auto mx-auto flex w-full max-w-md" role="group" aria-label="Paneller">
              {TABS.map(({ id, label, Icon }) => (
                <button key={id} className="seg !h-10 flex-1 !px-1" aria-pressed={panel === id} onClick={() => setPanel(id)}>
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-stretch justify-between gap-3">
            <aside className="flex w-[286px] flex-col justify-between gap-3">
              <div className="pointer-events-auto flex min-h-0 w-[272px] flex-col"><StripBay /></div>
              <RadarScope />
            </aside>
            <div className="flex min-w-0 flex-1 items-end justify-center"><ControlDock onResetView={resetView} /></div>
            <aside className="pointer-events-auto flex w-[290px] flex-col gap-2">
              <Telemetry />
              <EventLog />
              <WindControl />
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
