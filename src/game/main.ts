import '@fontsource/barlow-semi-condensed/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-ext-400.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-ext-600.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import '@fontsource/barlow-semi-condensed/latin-ext-800.css';
import './style.css';
import { GameAudio } from './audio';
import { MAPS, type MapDef } from './maps';
import { Game, type Command, type GameEvent, type Input } from './sim';
import { CMDS, save, store, Ui } from './ui';
import { View, type CameraMode } from './view';

const audio = new GameAudio();
audio.muted = save.muted;
let view: View;
try {
  view = new View(document.getElementById('scene') as HTMLCanvasElement);
} catch (e) {
  document.getElementById('ui')!.innerHTML = '<section class="screen"><div class="card"><h2>3B görüntü açılamadı</h2><p>Oyun WebGL 2 ister. Tarayıcını güncelle ya da donanım hızlandırmayı aç.</p></div></section>';
  throw e;
}

/** Menü arkasındaki tanıtım uçuşu da aynı simülasyondur, yalnızca görev vermez. */
function demo(map: MapDef): Game {
  const g = new Game(map);
  const f = map.flats.find((t) => t.town) ?? map.flats[0];
  Object.assign(g.leader, { x: f.x - 60, z: f.z + 190, y: map.height(f.x, f.z) + 85, hdg: 0.5 });
  Object.assign(g.wing, { x: g.leader.x + 14, z: g.leader.z + 12, y: g.leader.y, hdg: 0.5 });
  g.nextObj = Infinity;
  g.autopilot = true;
  return g;
}

let game = demo(MAPS[0]);
let ending = 0;
let endInfo: Extract<GameEvent, { type: 'end' }> | null = null;
const keys = new Set<string>();
const stick = { x: 0, y: 0, id: -1 };
let boost = false;

const ui: Ui = new Ui(
  {
    start(map, endless) {
      audio.start();
      audio.order();
      prepare(map, () => launch(new Game(map, endless)));
      if (ui.touch && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => undefined);
    },
    preview(map) { prepare(map, () => { game = demo(map); view.load(map); }); },
    command, camera, click: () => { audio.start(); audio.click(); },
    pause(on) { audio.click(); if (on) ui.pause(); else ui.show('play'); },
    menu() { view.menu = true; game = demo(game.map); view.load(game.map); ui.show('menu'); },
    retry() { launch(new Game(game.map, game.endless)); },
    auto() { game.autopilot = !game.autopilot; audio.click(); },
    target() { game.cycleTarget(); audio.click(); },
    formation() { game.cycleFormation(); },
    mute() { save.muted = !save.muted; audio.mute(save.muted); store(); ui.pause(); },
  },
  view,
);

/** Harita kurmak bir an sürer; ekran donmuş görünmesin diye önce bilgi yazısı çizilir. */
function prepare(map: MapDef, done: () => void): void {
  if (view.loaded(map)) { done(); return; }
  ui.busy(true);
  requestAnimationFrame(() => setTimeout(() => { done(); ui.busy(false); last = performance.now(); }, 30));
}

function launch(g: Game): void {
  game = g;
  ending = 0;
  endInfo = null;
  view.menu = false;
  view.load(g.map);
  ui.bind(g);
  ui.begin(g);
}

function command(c: Command): void {
  if (ui.screen !== 'play') return;
  if (c === 'form' && game.mode === 'form' && !game.queue) { game.cycleFormation(); audio.order(); return; }
  if (game.command(c)) { audio.order(); navigator.vibrate?.(18); } else audio.deny();
}

function camera(): void {
  const all: CameraMode[] = ['takip', 'burun', 'kanat', 'kus'];
  view.mode = all[(all.indexOf(view.mode) + 1) % all.length];
  ui.flash({ takip: 'Takip kamerası', burun: 'Burun kamerası', kanat: '2. İHA’yı izle', kus: 'Yüksek bakış' }[view.mode]);
  audio.click();
}

addEventListener('keydown', (e) => {
  if (ui.screen === 'menu' || ui.screen === 'end' || ui.screen === 'learn') return;
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Escape') {
    if (ui.screen === 'play') ui.pause(); else ui.show('play');
    return;
  }
  if (e.code === 'KeyM' && (ui.screen === 'play' || ui.screen === 'map')) ui.tactical();
  if (ui.screen !== 'play') return;
  keys.add(e.code);
  const n = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
  if (n) command(CMDS[Number(n[1]) - 1]);
  if (e.code === 'KeyC') camera();
  if (e.code === 'KeyP') { game.autopilot = !game.autopilot; audio.click(); }
  if (e.code === 'Tab') { game.cycleTarget(); audio.click(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && ui.screen === 'play' && !game.over) ui.pause(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', () => view.resize());

// Dokunmatik çubuk: parmak merkezden kaysa da takip eder.
const pad = ui.stick;
const move = (e: PointerEvent) => {
  const r = pad.getBoundingClientRect(), R = r.width / 2;
  let x = (e.clientX - r.left - R) / (R * 0.8), y = (e.clientY - r.top - R) / (R * 0.8);
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  stick.x = x;
  stick.y = y;
  (pad.firstElementChild as HTMLElement).style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`;
};
pad.addEventListener('pointerdown', (e) => { stick.id = e.pointerId; pad.setPointerCapture(e.pointerId); move(e); });
pad.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) move(e); });
const release = () => { stick.x = stick.y = 0; stick.id = -1; (pad.firstElementChild as HTMLElement).style.transform = ''; };
pad.addEventListener('pointerup', release);
pad.addEventListener('pointercancel', release);
ui.boost.addEventListener('pointerdown', (e) => { boost = true; ui.boost.setPointerCapture(e.pointerId); });
for (const t of ['pointerup', 'pointercancel']) ui.boost.addEventListener(t, () => (boost = false));

function input(): Input {
  const k = (...c: string[]) => (c.some((x) => keys.has(x)) ? 1 : 0);
  const turn = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + stick.x;
  const climb = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') - stick.y;
  if (game.autopilot && ui.screen === 'play' && (Math.abs(turn) > 0.3 || Math.abs(climb) > 0.3)) game.autopilot = false;
  return { turn, climb, boost: boost || !!k('ShiftLeft', 'ShiftRight', 'Space') };
}

function react(e: GameEvent): void {
  view.handle(e, game);
  if (view.menu) return;
  ui.handle(e, game);
  switch (e.type) {
    case 'radio': audio.radio(); break;
    case 'boom': audio.boom(); navigator.vibrate?.(120); break;
    case 'zap': audio.zap(); break;
    case 'drop': audio.drop(); break;
    case 'found': case 'mark': case 'objectiveDone': audio.found(); break;
    case 'end': endInfo = e; ending = e.win ? 2.2 : 2.6; if (e.win) audio.win(); else audio.lose(); break;
  }
}

let last = performance.now();
let acc = 0;
const STEP = 1 / 60;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const running = view.menu || ui.screen === 'play';
  if (running) {
    const i = input();
    acc += dt;
    while (acc >= STEP) { game.step(STEP, i); acc -= STEP; }
    for (const e of game.events.splice(0)) react(e);
  }
  view.render(game, running ? dt : 0, ui.pipRect());
  if (ui.screen === 'play') {
    ui.update(game, dt);
    audio.flight(game.leader.speed, !game.over, game.leader.bank);
    if (game.leader.hp < 25 || game.leader.y - game.ground(game.leader.x, game.leader.z) < 20) audio.warn();
    if (endInfo && (ending -= dt) <= 0) { ui.end(game, endInfo.win, endInfo.reason); endInfo = null; }
  } else audio.flight(50, false, 0);
}

ui.show('menu');
ui.busy(true);
requestAnimationFrame(() => setTimeout(() => { view.load(MAPS[0]); ui.busy(false); requestAnimationFrame(frame); }, 30));
if (import.meta.env.DEV) Object.assign(window, { oyun: { get game() { return game; }, view, ui } });
