import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { nfzDistance, segmentHitsNfz, legPoints } from '../src/sim/navigation';
import { NFZ } from '../src/sim/config';
import { run } from './helpers';

describe('kule komutları', () => {
  it('tatbikat çözüm uyarısı üretir ve temizlenir', () => {
    const sim = new Simulation(7);
    run(sim, 5);
    expect(sim.triggerConflictDrill()).not.toBeNull();
    let ra = false;
    run(sim, 90, () => { ra ||= !!sim.criticalAlert; });
    expect(ra).toBe(true);
    expect(sim.log.some((l) => l.text.includes('çakışma çözüldü'))).toBe(true);
  });

  it('uyarı titremez: aynı çift 6 saniye içinde yeniden alarm vermez', () => {
    const sim = new Simulation(7);
    const cleared = new Map<string, number>();
    let active = new Set<string>();
    let flicker = 0;
    let red = 0;
    let steps = 0;
    run(sim, 900, () => {
      const now = new Set(sim.alerts.filter((a) => a.level === 'resolution').map((a) => a.key));
      for (const k of now) if (!active.has(k) && sim.time - (cleared.get(k) ?? -99) < 6) flicker++;
      for (const k of active) if (!now.has(k)) cleared.set(k, sim.time);
      active = now;
      steps++;
      if (now.size) red++;
    });
    expect(flicker).toBe(0);
    // Alarm nadir kalmalı, yoksa anlamını yitirir.
    expect(red / steps).toBeLessThan(0.1);
  });

  it('atanan nokta yasak bölgenin dışına taşınır ve ona ulaşılır', () => {
    const sim = new Simulation(7);
    const wp = sim.assignWaypoint('KSF-31', NFZ.x + 10, NFZ.z, 200)!;
    expect(nfzDistance(wp.x, wp.z)).toBeGreaterThan(0);
    expect(sim.get('KSF-31')!.waypoints[0].id).toBe(wp.id);
    run(sim, 160);
    expect(sim.log.some((l) => l.text.includes(`${wp.name} noktasına ulaştı`))).toBe(true);
  });

  it('acil durumdaki araç iner ve durum kapanır', () => {
    const sim = new Simulation(7);
    expect(sim.triggerEmergency('DVR-01')).toBe('DVR-01');
    run(sim, 500);
    expect(sim.get('DVR-01')!.emergency).toBeNull();
  });

  it('görev tamamlanır', () => {
    const sim = new Simulation(3);
    const id = sim.dispatchMission()!;
    expect(id).toBeTruthy();
    run(sim, 260);
    expect(sim.missions).toMatchObject([{ aircraftId: id, state: 'done' }]);
  });

  it('rota çizgisi yasak bölgeyi kesmez', () => {
    const pts = [{ x: 0, z: 390 }, ...legPoints(0, 390, 900, 380)];
    for (let i = 1; i < pts.length; i++)
      expect(segmentHitsNfz(pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z, NFZ.radius)).toBe(false);
  });
});
