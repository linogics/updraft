import { describe, expect, it } from 'vitest';

import type { Fix, Phase, Thermal } from '../model.ts';
import { chain, circle, type Start, straight } from '../testing/tracks.ts';
import { bestClimbOf, computeEfficiency } from './efficiency.ts';
import { detectPhases } from './phases.ts';
import { computeSeries } from './series.ts';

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

describe('skipped lift', () => {
  const glide =
    (duration: number, climb = -1) =>
    (f: Start) =>
      straight(f, { headingDeg: 0, speed: 10, climb, duration });
  const thermalling = (f: Start) => circle(f, { radius: 40, period: 20, climb: 2, duration: 120 });
  const skippedIn = (fixes: Fix[]) => {
    const { vario, heading } = computeSeries(fixes);
    return computeEfficiency(fixes, detectPhases(fixes, heading), [], null, vario).skippedLift;
  };

  const skipped = (...segments: ((f: Start) => Fix[])[]) => skippedIn(chain(...segments));

  it('is the best lift that a straight glide passed', () => {
    expect(skipped(glide(120), glide(30, 1.5), glide(120))).toBeCloseTo(1.5, 1);
    expect(skipped(glide(120), glide(30, 2.5), glide(60), glide(30, 1.5), glide(120))).toBeCloseTo(2.5, 1);
  });

  it('counts lift that lasts to the end of the glide', () => {
    expect(skipped(glide(120), glide(30, 1.5))).toBeCloseTo(1.5, 1);
  });

  it('ignores weak and short lift', () => {
    expect(skipped(glide(120), glide(60, 0.9), glide(120))).toBeNull();
    expect(skipped(glide(120), glide(60, 1.2), glide(120))).toBeCloseTo(1.2, 1);
    expect(skipped(glide(120), glide(16, 2), glide(120))).toBeNull();
    expect(skipped(glide(120), glide(24, 2), glide(120))).not.toBeNull();
  });

  it('counts lift in straight flight only, not while the pilot turns to and fro', () => {
    const zigzag = Array.from(
      { length: 12 },
      (_, i) => (f: Start) => straight(f, { headingDeg: i % 2 ? 90 : 0, speed: 10, climb: 1.5, duration: 10 })
    );
    const fixes = chain(glide(120), ...zigzag, glide(120));
    expect(detectPhases(fixes, computeSeries(fixes).heading).map((p) => p.kind)).toContain('searching');
    expect(skippedIn(fixes)).toBeNull();
  });

  it('leaves out the way into and out of a thermal', () => {
    expect(skipped(glide(120), glide(30, 2), thermalling, glide(120))).toBeNull();
    expect(skipped(glide(120), thermalling, glide(30, 2), glide(120))).toBeNull();
    expect(skipped(thermalling, glide(45), glide(30, 1.5), glide(90))).toBeCloseTo(1.5, 1);
  });

  // Level flight and climbs only, so the track was never higher than where the climb starts.
  it('leaves out launches that the pilot never was above', () => {
    // Winch or tow, then away on a glide.
    expect(skipped(glide(30, 0), glide(60, 5), glide(200))).toBeNull();
    // Cable car.
    expect(skipped(glide(30, 0), glide(300, 3), glide(120, 0))).toBeNull();
    // A hill launch straight into lift looks the same and is left out too.
    expect(skipped(glide(20, 0), glide(60, 2), glide(200))).toBeNull();
  });

  it('counts lift found after height was lost', () => {
    expect(skipped(glide(30, 0), glide(60), glide(30, 1.5), glide(120))).toBeCloseTo(1.5, 1);
    // 10 m are not enough.
    expect(skipped(glide(10), glide(20, 0), glide(30, 1.5), glide(120))).toBeNull();
  });
});
