import { describe, expect, it } from 'vitest';

import type { Fix } from '../model.ts';
import { chain, circle, straight } from '../testing/tracks.ts';
import { analyzeFlight } from './analyze.ts';
import { circleStats } from './circling.ts';

const flight = (fixes: Fix[]) => ({
  id: 'f',
  sourceName: 'f.igc',
  pilot: 'p',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes
});

const track = (direction: 1 | -1, drift?: { east: number; north: number }) =>
  chain(
    (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 }),
    (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 125, direction, drift }),
    (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 })
  );

describe('circleStats', () => {
  it('measures radius, bank, direction and climb of each circle', () => {
    const fixes = track(1);
    const a = analyzeFlight(flight(fixes));
    const list = circleStats(fixes, a.vario, a.heading, a.thermals[0], null);
    expect(list.length).toBeGreaterThanOrEqual(4);
    for (const c of list) {
      expect(c.direction).toBe('right');
      expect(c.radius).toBeCloseTo(45, -1);
      // atan(2π · 11.3 m/s / (9.81 · 25 s)) ≈ 16°
      expect(c.bank).toBeGreaterThan(14);
      expect(c.bank).toBeLessThan(18);
      expect(c.climb).toBeCloseTo(2, 0);
    }
  });

  it('tells left turns', () => {
    const fixes = track(-1);
    const a = analyzeFlight(flight(fixes));
    for (const c of circleStats(fixes, a.vario, a.heading, a.thermals[0], null)) expect(c.direction).toBe('left');
  });

  it('scores moving the centre toward the best lift, without the wind drift', () => {
    const fixes = track(1, { east: 5, north: 0 });
    const a = analyzeFlight(flight(fixes));
    const th = a.thermals[0];
    // Strongest lift on the east side of every circle: the drift moves the centre there.
    const east = (i: number) => fixes[i].lon;
    const vario = fixes.map((_, i) => east(i));
    const plain = circleStats(fixes, vario, a.heading, th, null);
    expect(plain[0].centring).toBeNull();
    for (const c of plain.slice(1)) expect(c.centring!).toBeGreaterThan(0.5);

    const corrected = circleStats(fixes, vario, a.heading, th, { x: 5, y: 0 });
    for (const c of corrected.slice(1)) expect(Math.abs(c.centring!)).toBeLessThan(0.2);

    const west = circleStats(
      fixes,
      fixes.map((f) => -f.lon),
      a.heading,
      th,
      null
    );
    for (const c of west.slice(1)) expect(c.centring!).toBeLessThan(-0.5);
  });

  it('sums left and right turns for the flight', () => {
    const fixes = track(1);
    const { circling } = analyzeFlight(flight(fixes));
    expect(circling.thermals).toHaveLength(1);
    expect(circling.summary.rightShare).toBe(1);
    expect(circling.summary.leftClimb).toBeNull();
    expect(circling.summary.rightClimb).toBeCloseTo(2, 0);
    expect(circling.summary.avgRadius).toBeCloseTo(45, -1);
  });
});
