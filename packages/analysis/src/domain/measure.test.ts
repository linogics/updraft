import { describe, expect, it } from 'vitest';

import { destination } from './geo';
import { clearance, measureSegment, samplePoints } from './measure';

const A = { lat: 46.5, lon: 8 };
const B = destination(A, 90, 1_000);

describe('samplePoints', () => {
  it('samples every step including both ends', () => {
    const s = samplePoints(A, B, 100);
    expect(s).toHaveLength(11);
    expect(s[0].distance).toBe(0);
    expect(s.at(-1)!.distance).toBeCloseTo(1_000, 0);
  });

  it('caps the number of samples', () => {
    expect(samplePoints(A, destination(A, 90, 100_000), 50, 500)).toHaveLength(500);
  });

  it('gives one point for a zero segment', () => {
    expect(samplePoints(A, A, 50)).toHaveLength(1);
  });
});

describe('measureSegment', () => {
  it('gives distance, bearing, height difference and glide ratio', () => {
    const s = measureSegment({ ...A, height: 2000 }, { ...B, height: 1900 });
    expect(s.distance).toBeCloseTo(1_000, 0);
    expect(s.bearing).toBeCloseTo(90, 0);
    expect(s.heightDiff).toBe(-100);
    expect(s.glide).toBeCloseTo(10, 1);
  });

  it('has no glide ratio without a height difference', () => {
    expect(measureSegment({ ...A, height: 100 }, { ...B, height: 100 }).glide).toBeNull();
    expect(measureSegment(A, B).glide).toBeNull();
  });
});

describe('clearance', () => {
  it('finds the lowest margin of the straight line over the ground', () => {
    const ground = [
      { distance: 0, height: 1000, lat: 0, lon: 0 },
      { distance: 500, height: 1450, lat: 1, lon: 1 },
      { distance: 1000, height: 1000, lat: 2, lon: 2 }
    ];
    const c = clearance(ground, 1500, 1500)!;
    expect(c.min).toBe(50);
    expect(c.at).toEqual({ lat: 1, lon: 1, distance: 500 });
  });

  it('is null without ground', () => {
    expect(clearance([], 1, 1)).toBeNull();
  });
});
