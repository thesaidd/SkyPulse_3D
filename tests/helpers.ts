import { expect } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { terrainHeight } from '../src/sim/terrain';
import { tcasActive } from '../src/sim/tcas';

export function run(sim: Simulation, seconds: number, each?: () => void) {
  for (let t = 0; t < seconds; t += 1 / 20) {
    sim.advance(1 / 20);
    each?.();
  }
}

/** 50 sim-dakikası boyunca güvenlik değişmezlerini denetler. */
export function soak(seed: number, windSpeed: number) {
  const sim = new Simulation(seed);
  sim.wind = { speed: windSpeed, from: 230 };
  let minSep = Infinity;
  let minAgl = Infinity;
  const phases = new Set<string>();
  let landings = 0;
  let k = 0;
  const prev = new Map<string, string>();
  run(sim, 3000, () => {
    if (++k % 2400 === 0) sim.triggerConflictDrill();
    if (k % 3100 === 0) sim.dispatchMission();
    if (k % 9000 === 0) sim.triggerEmergency(null);
    for (const a of sim.fleet) {
      phases.add(a.phase);
      if (a.phase === 'service' && prev.get(a.id) !== 'service') landings++;
      prev.set(a.id, a.phase);
      if (['enroute', 'rtb', 'hold', 'loiter'].includes(a.phase))
        minAgl = Math.min(minAgl, a.pos.y - terrainHeight(a.pos.x, a.pos.z));
    }
    for (let i = 0; i < sim.fleet.length; i++)
      for (let j = i + 1; j < sim.fleet.length; j++) {
        const a = sim.fleet[i], b = sim.fleet[j];
        if (!tcasActive(a) || !tcasActive(b)) continue;
        minSep = Math.min(minSep, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z));
      }
  });
  const stuck = sim.fleet.filter((a) => a.phaseTime > 700 && a.phase !== 'enroute').map((a) => `${a.id}:${a.phase}`);
  expect(phases.size).toBe(12);
  expect(sim.nfzBreaches).toBe(0);
  expect(minSep).toBeGreaterThan(9);
  expect(minAgl).toBeGreaterThan(18);
  expect(landings).toBeGreaterThan(10);
  expect(stuck).toEqual([]);
}
