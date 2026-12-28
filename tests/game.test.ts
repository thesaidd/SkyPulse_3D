import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/game/maps';
import { Game } from '../src/game/sim';

const idle = { turn: 0, climb: 0, boost: false };
const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

/** Otomatik pilot + önerilen emirler: haritanın baştan sona bitirilebildiğini sınar. */
function play(g: Game, limit: number) {
  g.autopilot = true;
  let think = 0;
  while (!g.over && g.time < limit) {
    g.step(1 / 30, idle);
    g.events.length = 0;
    if ((think -= 1 / 30) > 0) continue;
    think = 1;
    const s = g.suggested;
    if (s && g.wingAlive && !g.queue && g.mode !== s && g.mode !== 'base') g.command(s);
    for (const c of [g.leader, g.wing]) expect(Number.isFinite(c.x + c.y + c.z + c.hdg)).toBe(true);
  }
  return g;
}

describe('ikili kol oyunu', () => {
  for (const m of MAPS) for (const seed of [3, 11, 29]) it(`${m.id} bitirilebilir (${seed})`, () => {
    const g = play(new Game(m, false, seeded(seed)), 1200);
    // Süre yıldızı otomatik pilota göre pay bırakmalı ama bedava olmamalı.
    expect(g.time).toBeLessThan(m.par);
    expect(g.time).toBeGreaterThan(m.par * 0.4);
    expect(g.over).toBe('win');
  });

  it('serbest devriye görev üretmeye devam eder', () => {
    const g = play(new Game(MAPS[0], true, seeded(5)), 700);
    expect(g.stats.done).toBeGreaterThan(5);
  });

  it('bağ yokken emir bekler, bağ gelince ulaşır', () => {
    const g = new Game(MAPS[1], false, seeded(1));
    g.wing.x = 1000; g.wing.z = -1000;
    g.step(1 / 60, idle);
    expect(g.command('scan')).toBe(true);
    for (let i = 0; i < 60; i++) g.step(1 / 60, idle);
    expect(g.queue).not.toBeNull();
    expect(g.mode).toBe('form');
    Object.assign(g.wing, { x: g.leader.x + 30, z: g.leader.z, y: g.leader.y });
    for (let i = 0; i < 180; i++) g.step(1 / 60, idle);
    expect(g.mode).toBe('scan');
  });

  it('pili azalan 2. İHA kendi kararıyla ikmale gider, sonra işine döner', () => {
    const g = new Game(MAPS[0], false, seeded(4));
    g.autopilot = true;
    for (let i = 0; i < 60; i++) g.step(1 / 60, idle);
    g.command('scan');
    for (let i = 0; i < 240; i++) g.step(1 / 60, idle);
    expect(g.mode).toBe('scan');
    const left = g.cells.filter((c) => !c.done).length;
    g.battery = 17;
    g.step(1 / 60, idle);
    expect(g.mode).toBe('base');
    for (let i = 0; i < 60 * 90 && g.mode === 'base'; i++) g.step(1 / 60, idle);
    expect(g.mode).toBe('scan');
    expect(g.battery).toBeGreaterThan(95);
    expect(g.cells.filter((c) => !c.done).length).toBeLessThanOrEqual(left);
  });

  it('pil biterse 2. İHA kaybedilir', () => {
    const g = new Game(MAPS[0], false, seeded(4));
    g.step(1 / 60, idle);
    g.battery = 0.001;
    for (let i = 0; i < 30; i++) g.step(1 / 60, idle);
    expect(g.wingAlive).toBe(false);
  });

  it('tırmanış hız kaybettirir, alçalış kazandırır', () => {
    const speed = (climb: number) => {
      const g = new Game(MAPS[1], false, seeded(2));
      g.leader.y = 180;
      for (let i = 0; i < 150; i++) g.step(1 / 60, { turn: 0, climb, boost: false });
      return g.leader.speed;
    };
    expect(speed(1)).toBeLessThan(speed(0) - 2);
    expect(speed(-1)).toBeGreaterThan(speed(0) + 2);
  });

  it('haritadan seçilen nokta yalnız bir emir için geçerlidir', () => {
    const g = new Game(MAPS[0], false, seeded(1));
    for (let i = 0; i < 120; i++) g.step(1 / 60, idle);
    g.pick(-700, 300);
    g.command('scan');
    expect(g.queue).toMatchObject({ x: -700, z: 300 });
    g.command('scan');
    expect(g.queue).toMatchObject({ x: 190, z: 60 });
  });

  it('işaretlenmemiş hedefe dalış reddedilir', () => {
    const g = new Game(MAPS[2], false, seeded(1));
    g.step(1 / 60, idle);
    expect(g.command('dive')).toBe(false);
  });

  it('düz uçuşta 2. İHA kolda kalır', () => {
    const g = new Game({ ...MAPS[0], height: () => 0 }, false, seeded(1));
    g.leader.y = g.wing.y = 120;
    for (let i = 0; i < 60 * 8; i++) g.step(1 / 60, idle);
    const d = Math.hypot(g.leader.x - g.wing.x, g.leader.z - g.wing.z);
    expect(d).toBeGreaterThan(25);
    expect(d).toBeLessThan(60);
  });
});
