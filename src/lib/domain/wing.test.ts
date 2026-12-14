import { destination } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { describe, expect, it } from 'vitest';

import { turnBank, wingPose } from './wing';

const ORIGIN = { lat: 46, lon: 8 };

/** One fix per second along a path of [bearing, distance] steps from the origin. */
const straight = (bearingDeg: number, speed: number, seconds: number): Fix[] =>
  Array.from({ length: seconds + 1 }, (_, s) => ({
    t: s * 1000,
    ...destination(ORIGIN, bearingDeg, speed * s),
    alt: 1000
  }));

/** Circle of the given radius flown clockwise at constant speed. */
const circle = (radius: number, speed: number, seconds: number): Fix[] => {
  const omega = speed / radius;
  return Array.from({ length: seconds + 1 }, (_, s) => {
    const a = omega * s;
    // Centre is east of the origin, the pilot starts heading north and turns right.
    const east = destination(ORIGIN, 90, radius);
    const p = destination(east, 270 + (a * 180) / Math.PI, radius);
    return { t: s * 1000, ...p, alt: 1000 };
  });
};

describe('wingPose', () => {
  it('flies straight with no bank and the track heading', () => {
    const pose = wingPose(straight(135, 10, 60), 30_000);
    expect(pose.bank).toBeCloseTo(0, 3);
    expect(pose.heading).toBeCloseTo(135, 1);
  });

  it('banks right in a steady right turn by atan(v * omega / g)', () => {
    const [radius, speed] = [40, 12];
    const pose = wingPose(circle(radius, speed, 120), 60_000);
    const expected = (Math.atan((speed * (speed / radius)) / 9.81) * 180) / Math.PI;
    expect(expected).toBeGreaterThan(15);
    expect(pose.bank).toBeGreaterThan(0);
    expect(Math.abs(pose.bank - expected)).toBeLessThan(2);
  });

  it('banks left in a left turn', () => {
    expect(wingPose(mirror(circle(40, 12, 120)), 60_000).bank).toBeLessThan(0);
  });

  it('smooths a sudden turn so the bank does not jump', () => {
    // North for 30 s, then east: a 90 degree corner.
    const north = straight(0, 10, 30);
    const east = straight(90, 10, 30).map((f, i) => ({
      t: (31 + i) * 1000,
      ...destination(north[30], 90, 10 * (i + 1)),
      alt: f.alt
    }));
    const fixes = [...north, ...east];
    let worst = 0;
    let prev = wingPose(fixes, 20_000).bank;
    for (let t = 20_100; t <= 45_000; t += 100) {
      const b = wingPose(fixes, t).bank;
      worst = Math.max(worst, Math.abs(b - prev));
      prev = b;
    }

    expect(worst).toBeLessThan(2);
  });
});

/** Mirrors a track west to east so a right turn becomes a left turn. */
function mirror(fixes: Fix[]): Fix[] {
  return fixes.map((f) => ({ ...f, lon: 2 * ORIGIN.lon - f.lon }));
}

describe('turnBank', () => {
  it('is clamped to 60 degrees', () => {
    expect(turnBank(30, 3)).toBe(60);
    expect(turnBank(30, -3)).toBe(-60);
  });
});
