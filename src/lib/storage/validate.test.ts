import { describe, expect, it } from 'vitest';

import { isClubStats } from './validate';

describe('isClubStats', () => {
  const ok = {
    v: 1,
    pilot: 'P',
    date: '2026-01-01',
    site: null,
    glider: null,
    durationS: 1,
    freeDistanceKm: 1,
    maxAltMsl: 1,
    maxGain: 1,
    bestClimb: 1,
    bestThermalGain: 1
  };

  it('accepts a valid summary and rejects bad ones', () => {
    expect(isClubStats(ok)).toBe(true);
    expect(isClubStats({ ...ok, xc: { league: 'FAI', points: 1, distanceKm: 1, kind: 'fai', speedKmh: 20 } })).toBe(
      true
    );
    expect(isClubStats({ ...ok, v: 2 })).toBe(false);
    expect(isClubStats({ ...ok, maxGain: Infinity })).toBe(false);
    expect(isClubStats({ ...ok, durationS: '5' })).toBe(false);
    expect(isClubStats({ ...ok, maxAgl: NaN })).toBe(false);
    expect(isClubStats({ ...ok, xc: { league: 'FAI' } })).toBe(false);
    expect(isClubStats(null)).toBe(false);
  });
});
