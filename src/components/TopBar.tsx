import { useState } from 'react';
import { Flame, MoonStar, Pause, Play, Sunset, Volume2, VolumeX } from 'lucide-react';
import { sim, useSimTick, useStore, type SoundChannel } from '../state/store';
import type { SimSpeed, VisualFilter } from '../types';
import { isGrounded } from '../sim/flight';
import { clock } from './format';

const FILTERS: Array<{ id: VisualFilter; label: string; Icon: typeof MoonStar }> = [
  { id: 'night', label: 'Gece', Icon: MoonStar },
  { id: 'sunset', label: 'Gün batımı', Icon: Sunset },
  { id: 'thermal', label: 'Termal', Icon: Flame },
];
const SPEEDS: SimSpeed[] = [1, 2, 5];
const CHANNELS: Array<{ id: SoundChannel; label: string }> = [
  { id: 'ping', label: 'Radar' },
  { id: 'alert', label: 'Çarpışma uyarısı' },
  { id: 'wind', label: 'Rüzgar' },
];

function SoundControl() {
  const { soundOn, volume, channels, toggleSound, setVolume, toggleChannel } = useStore();
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <div className="panel flex">
        <button className="seg" aria-pressed={soundOn} onClick={() => { toggleSound(); setOpen(!soundOn); }}>
          {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <span className="max-sm:hidden">{soundOn ? 'Ses açık' : 'Ses kapalı'}</span>
        </button>
        <button className="seg border-l border-rule !px-2" aria-expanded={open} aria-label="Ses ayarları" onClick={() => setOpen(!open)}>
          <span aria-hidden className={`block size-0 border-x-4 border-t-5 border-x-transparent border-t-current ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div className="panel absolute top-10 right-0 z-30 w-52 space-y-2 !bg-panel p-3" tabIndex={-1}>
          <label className="flex items-center gap-3">
            Seviye
            <input type="range" className="slider min-w-0 flex-1" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(+e.target.value)} />
          </label>
          {CHANNELS.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="size-4 accent-paper" checked={channels[c.id]} onChange={() => toggleChannel(c.id)} />
              {c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  useSimTick();
  const { filter, setFilter, speed, setSpeed, paused, togglePause } = useStore();
  const airborne = sim.fleet.filter((a) => !isGrounded(a)).length;
  return (
    <header className="pointer-events-none flex flex-wrap items-start justify-between gap-2">
      <div className="flex items-baseline gap-4 px-1 [text-shadow:0_1px_6px_#000]">
        <h1 className="text-[22px] leading-8 font-semibold">SkyPulse 3D</h1>
        <span className="font-data text-[15px]" title="Simülasyon süresi">{clock(sim.time)}</span>
        <span className="text-ink/80 max-md:hidden">{airborne} araç havada, {sim.fleet.length - airborne} araç yerde</span>
      </div>
      <div className="pointer-events-auto flex flex-wrap gap-2">
        <div className="panel flex" role="group" aria-label="Görünüm filtresi">
          {FILTERS.map(({ id, label, Icon }) => (
            <button key={id} className="seg" aria-pressed={filter === id} aria-label={label} title={label} onClick={() => setFilter(id)}>
              <Icon size={16} />
              <span className="max-lg:hidden">{label}</span>
            </button>
          ))}
        </div>
        <div className="panel flex" role="group" aria-label="Simülasyon hızı">
          <button className="seg !px-2.5" aria-pressed={paused} aria-label={paused ? 'Sürdür' : 'Duraklat'} title={paused ? 'Sürdür (boşluk)' : 'Duraklat (boşluk)'} onClick={togglePause}>
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
          {SPEEDS.map((s) => (
            <button key={s} className="seg font-data text-[13px]" aria-pressed={!paused && speed === s} onClick={() => setSpeed(s)}>
              {s}x
            </button>
          ))}
        </div>
        <SoundControl />
      </div>
    </header>
  );
}
