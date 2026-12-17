import { describe, expect, it } from 'vitest';

import { isClubStats, isFlightData } from './validate';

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

describe('isFlightData', () => {
  const ok = {
    date: '2026-01-01',
    pilot: 'P',
    sourceName: 'a.igc',
    hasTrack: true,
    fixCount: 1,
    startTime: 1,
    endTime: 2
  };

  it('accepts allowOriginal only as a boolean', () => {
    expect(isFlightData(ok)).toBe(true);
    expect(isFlightData({ ...ok, allowOriginal: true })).toBe(true);
    expect(isFlightData({ ...ok, allowOriginal: 'yes' })).toBe(false);
  });

  it('accepts visibility only as private or public', () => {
    expect(isFlightData({ ...ok, visibility: 'public' })).toBe(true);
    expect(isFlightData({ ...ok, visibility: 'private' })).toBe(true);
    expect(isFlightData({ ...ok, visibility: 'everyone' })).toBe(false);
    expect(isFlightData({ ...ok, visibility: true })).toBe(false);
  });
});
