import { describe, expect, it } from 'vitest';

import type { Phase, Thermal } from '../model.ts';
import { chain, straight } from '../testing/tracks.ts';
import { bestClimbOf, computeEfficiency } from './efficiency.ts';

const thermal = (avgClimb: number, gain: number, duration: number): Thermal => ({
  start: 0,
  end: 1,
  duration,
  entryAlt: 0,
  exitAlt: gain,
  gain,
  avgClimb,
  maxClimb: avgClimb,
  centerLat: 0,
  centerLon: 0
});

describe('bestClimbOf', () => {
  it('takes the highest average climb over all lists', () => {
    expect(bestClimbOf([[thermal(1, 100, 100)], [thermal(3, 300, 100), thermal(2, 200, 100)]])).toBe(3);
  });

  it('is null without a climb above zero', () => {
    expect(bestClimbOf([])).toBeNull();
    expect(bestClimbOf([[], [thermal(0, 0, 10)]])).toBeNull();
  });
});

describe('computeEfficiency', () => {
  // 100 s climb, then 100 s glide at 10 m/s.
  const fixes = chain(
    (f) => straight(f, { headingDeg: 0, speed: 0, climb: 3, duration: 100 }),
    (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 100 })
  );
  const phases: Phase[] = [
    { kind: 'thermalling', start: 0, end: 100 },
    { kind: 'gliding', start: 101, end: fixes.length - 1 }
  ];
  const thermals = [thermal(3, 300, 100)];

  it('splits time and measures speeds', () => {
    const e = computeEfficiency(fixes, phases, thermals, 4);
    expect(e.phaseTime.thermalling).toBe(100);
    expect(e.phaseTime.searching).toBe(0);
    expect(e.timeLost).toBe(100);
    expect(e.glideSpeed).toBeCloseTo(10, 1);
    expect(e.overallSpeed).toBeCloseTo(5, 0);
  });

  it('compares the time weighted climb with the best climb', () => {
    const e = computeEfficiency(fixes, phases, [thermal(3, 300, 100), thermal(1, 50, 50)], 4);
    expect(e.avgClimb).toBeCloseTo(350 / 150, 5);
    expect(e.bestClimb).toBe(4);
    expect(e.climbEfficiency).toBeCloseTo(350 / 150 / 4, 5);
  });

  it('gives null where there is nothing to compare', () => {
    const e = computeEfficiency(fixes, [], [], null);
    expect(e.avgClimb).toBeNull();
    expect(e.climbEfficiency).toBeNull();
    expect(e.glideSpeed).toBeNull();
    expect(computeEfficiency(fixes, phases, thermals, null).climbEfficiency).toBeNull();
  });
});
