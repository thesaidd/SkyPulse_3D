import { Crosshair, Orbit, Plane, Radar, RotateCcw, Siren, Video } from 'lucide-react';
import { sim, useStore } from '../state/store';
import type { CameraMode } from '../types';

const MODES: Array<{ id: CameraMode; label: string; Icon: typeof Orbit; key: string }> = [
  { id: 'orbit', label: 'Yörünge', Icon: Orbit, key: 'O' },
  { id: 'chase', label: 'Takip', Icon: Video, key: 'T' },
  { id: 'fpv', label: 'Kokpit', Icon: Plane, key: 'K' },
];

export function ControlDock({ onResetView }: { onResetView: () => void }) {
  const { camera, setCamera, select, selectedId } = useStore();
  const act = (fn: () => string | null) => () => {
    const id = fn();
    if (id) select(id);
  };
  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
      <div className="panel flex" role="group" aria-label="Kamera">
        {MODES.map(({ id, label, Icon, key }) => (
          <button key={id} className="seg !h-9" aria-pressed={camera === id} title={`${label} (${key})`} onClick={() => setCamera(id)}>
            <Icon size={16} />
            {label}
          </button>
        ))}
        <button className="seg !h-9 border-l border-rule !px-2.5 disabled:opacity-40" disabled={camera !== 'orbit'} aria-label="Genel görünüme dön" title="Genel görünüme dön" onClick={onResetView}>
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="flex gap-2">
        <button className="action !h-9" onClick={act(() => sim.dispatchMission())}>
          <Radar size={16} />
          Yeni görev
        </button>
        <button className="action !h-9" title="İki aracı karşılıklı yönlendirip çarpışma önlemeyi sınar" onClick={act(() => sim.triggerConflictDrill())}>
          <Crosshair size={16} />
          Tatbikat
        </button>
        <button className="action action-danger !h-9" title="Seçili araca, seçim yoksa rastgele bir araca acil durum verir" onClick={act(() => sim.triggerEmergency(selectedId))}>
          <Siren size={16} />
          Acil durum
        </button>
      </div>
    </div>
  );
}
