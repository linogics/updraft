import { describe, expect, it } from 'vitest';

import { destination, distance } from '../domain/geo';
import { FAI_MIN_SHARE, faiSector, suggestTriangle, triangleSides } from './triangle';

const A = { lat: 46.5, lon: 8 };

describe('triangleSides', () => {
  it('splits an equilateral triangle into three equal shares', () => {
    const [b, c] = [destination(A, 60, 20_000), destination(A, 120, 20_000)];
    const t = triangleSides(A, b, c);
    expect(t.total).toBeCloseTo(60_000, -2);
    for (const s of t.shares) expect(s).toBeCloseTo(1 / 3, 2);
    expect(t.fai).toBe(true);
  });

  it('flags the short side of a flat triangle', () => {
    const b = destination(A, 90, 30_000);
    const c = destination(A, 95, 15_000);
    const t = triangleSides(A, b, c);
    expect(t.fai).toBe(false);
    expect(t.shares.some((s) => s < FAI_MIN_SHARE)).toBe(true);
  });
});

describe('suggestTriangle', () => {
  it('places an equilateral FAI triangle of the asked size, closed at the start', () => {
    const r = suggestTriangle(A, 60_000, 0);
    expect(r).toHaveLength(4);
    expect(r[3]).toEqual(A);
    const t = triangleSides(r[0], r[1], r[2]);
    expect(t.total).toBeCloseTo(60_000, -2);
    expect(t.fai).toBe(true);
  });

  it('points the triangle in the asked direction', () => {
    const [, b, c] = suggestTriangle(A, 60_000, 90);
    const mid = { lat: (b.lat + c.lat) / 2, lon: (b.lon + c.lon) / 2 };
    expect(mid.lon).toBeGreaterThan(A.lon);
    expect(Math.abs(mid.lat - A.lat)).toBeLessThan(0.01);
  });
});

describe('faiSector', () => {
  const b = destination(A, 90, 20_000);

  it('gives two closed rings, one each side of the first leg', () => {
    const rings = faiSector(A, b);
    expect(rings).toHaveLength(2);
    for (const ring of rings) {
      expect(ring.length).toBeGreaterThan(10);
      expect(ring[0]).toEqual(ring.at(-1));
    }

    expect(rings[0].every((p) => p.lat >= A.lat - 1e-9)).toBe(true);
    expect(rings[1].every((p) => p.lat <= A.lat + 1e-9)).toBe(true);
  });

  it('has its boundary where the shortest side is 28 percent', () => {
    for (const p of faiSector(A, b)[0].slice(0, -1)) {
      const t = triangleSides(A, b, p);
      expect(Math.min(...t.shares)).toBeCloseTo(FAI_MIN_SHARE, 2);
    }
  });

  it('is empty for a zero leg', () => {
    expect(faiSector(A, A)).toEqual([]);
  });

  it('keeps distances sane', () => {
    const far = faiSector(A, b)[0].reduce((d, p) => Math.max(d, distance(A, p)), 0);
    expect(far).toBeLessThan(60_000);
  });
});
