import { describe, expect, it } from 'vitest';

import { arrowLine, arrowTip, climbWinds, meanWind } from './climbWind';

const fixes = [0, 100_000, 200_000, 300_000, 400_000].map((t) => ({ t }));
const pt = (t: number, speed: number, direction: number) => ({ t, speed, direction });

describe('meanWind', () => {
  it('is null without samples', () => {
    expect(meanWind([])).toBeNull();
  });

  it('averages as vectors, so 350 and 10 degrees give north', () => {
    const w = meanWind([pt(0, 4, 350), pt(0, 4, 10)])!;
    expect(w.direction).toBeCloseTo(0, 5);
    expect(w.speed).toBeCloseTo(4 * Math.cos((10 * Math.PI) / 180), 5);
  });

  it('cancels opposite winds', () => {
    expect(meanWind([pt(0, 5, 90), pt(0, 5, 270)])!.speed).toBeCloseTo(0, 5);
  });
});

describe('climbWinds', () => {
  const thermals = [
    { start: 0, end: 1 },
    { start: 2, end: 3 },
    { start: 4, end: 4 }
  ];

  it('matches samples to the climb that contains their time', () => {
    const r = climbWinds(thermals, fixes, [pt(50, 5, 270), pt(250, 3, 90)]);
    expect(r.map((c) => [c.climb, c.speed, c.direction])).toEqual([
      [0, 5, 270],
      [1, 3, 90]
    ]);
  });

  it('leaves out climbs without a sample', () => {
    expect(climbWinds(thermals, fixes, [pt(1000, 5, 270)])).toEqual([]);
  });
});

describe('arrow', () => {
  const at = { lat: 47, lon: 8 };

  it('points where the wind blows to, a west wind goes east', () => {
    const tip = arrowTip(at, { speed: 5, direction: 270 });
    expect(tip.lon).toBeGreaterThan(8);
    expect(tip.lat).toBeCloseTo(47, 3);
  });

  it('draws tail, tip and two barbs', () => {
    const line = arrowLine(at, { speed: 5, direction: 270 });
    expect(line).toHaveLength(5);
    expect(line[0]).toEqual([8, 47]);
    expect(line[1]).toEqual(line[3]);
  });
});
