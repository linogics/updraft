import { analyzeFlight } from '@linogics/updraft-analysis/domain/analysis/analyze';
import { describe, expect, it } from 'vitest';

import { buildDemoFlights } from '#lib/demo/demoFlights';

import { coachFigures, terrainFigures } from './figures';
import { monthFlight } from './testData';

describe('coachFigures', () => {
  const flight = buildDemoFlights()[0];
  const analysis = analyzeFlight(flight);
  const f = coachFigures(flight.fixes, analysis);
  const circles = analysis.circling.thermals.flatMap((t) => t.circles);

  it('sums the circles of all climbs', () => {
    expect(f.circles).toBe(circles.length);
    expect(f.bank.n).toBe(circles.filter((c) => c.bank !== null).length);
    expect(f.leftS + f.rightS).toBeCloseTo(f.circleS);
    expect(f.bands.reduce((s, b) => s + b.n, 0)).toBe(f.bank.n);
  });

  it('splits the flight into the three phases', () => {
    const all = f.seconds.thermalling + f.seconds.gliding + f.seconds.searching;
    expect(all).toBeGreaterThan(0.95 * analysis.stats.duration);
  });

  it('leaves out spiral descents, they are no climbs', () => {
    const spiral = structuredClone(analysis);
    for (const c of spiral.circling.thermals.flatMap((t) => t.circles)) c.climb = -8;
    for (const t of spiral.thermals) t.avgClimb = -8;
    const s = coachFigures(flight.fixes, spiral);
    expect([s.circles, s.circleS, s.thermalS, s.weakS]).toEqual([0, 0, 0, 0]);
    const ground = Float32Array.from(flight.fixes, () => flight.fixes[0].alt + 2000);
    expect(terrainFigures(flight.fixes, spiral, ground)).toMatchObject({ circles: 0, lowCircles: 0 });
  });

  it('counts circles low above the ground', () => {
    const flat = (h: number) => Float32Array.from(flight.fixes, () => h);
    const takeoff = flight.fixes[0].alt;
    expect(terrainFigures(flight.fixes, analysis, flat(takeoff + 2000)).lowCircles).toBe(circles.length);
    // The ground is never taken further than the takeoff correction allows, so high circles stay high.
    const t = terrainFigures(flight.fixes, analysis, flat(takeoff));
    expect(t.circles).toBe(circles.length);
    expect(t.lowCircles).toBeLessThan(circles.length);
    expect(t.leeS).toBeNull();
  });

  it('leaves the sinking circles of the landing approach out of the low circle rule', () => {
    const takeoff = flight.fixes[0].alt;
    // High over flat ground until the last climb, then low.
    const last = circles.at(-1)!;
    const ground = Float32Array.from(flight.fixes, (p, i) => (i < last.start ? takeoff - 1000 : p.alt - 100));
    const count = (climb: number) => {
      const one = structuredClone(analysis);
      one.circling.thermals = [{ circles: [{ ...last, climb }] }] as typeof one.circling.thermals;
      const t = terrainFigures(flight.fixes, one, ground);
      return [t.lowCircles, t.circles];
    };

    expect(count(-1)).toEqual([0, 0]);
    // A circle that climbs is no approach, however low it is.
    expect(count(0.5)).toEqual([1, 1]);
  });

  it('has a helper for hand made figures', () => {
    expect(monthFlight('2026-05-01', { circles: 3 }).figures.circles).toBe(3);
  });
});
