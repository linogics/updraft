import { describe, expect, it } from 'vitest';

import { bestGlideWithWind, paramsOnTrack, type Polar, polarCurve, sinkAt, validPolar } from './polar';

// Roughly an EN B wing, m/s.
const polar: Polar = { vMinSink: 9.5, minSink: 1.1, vBestGlide: 11, bestGlide: 9, vTop: 15 };

describe('polar', () => {
  it('accepts a sound polar and rejects broken ones', () => {
    expect(validPolar(polar)).toBe(true);
    expect(validPolar({ ...polar, vBestGlide: 9 })).toBe(false);
    expect(validPolar({ ...polar, vTop: 11 })).toBe(false);
    expect(validPolar({ ...polar, minSink: 2 })).toBe(false);
    expect(validPolar({ ...polar, bestGlide: NaN })).toBe(false);
    expect(validPolar({ ...polar, bestGlide: 0 })).toBe(false);
  });

  it('passes through the two known points', () => {
    expect(sinkAt(polar, 9.5)).toBeCloseTo(1.1);
    expect(sinkAt(polar, 11)).toBeCloseTo(11 / 9);
  });

  it('sinks more beyond the best glide speed and clamps at top speed', () => {
    expect(sinkAt(polar, 13)).toBeGreaterThan(sinkAt(polar, 11));
    expect(sinkAt(polar, 40)).toBe(sinkAt(polar, 15));
  });

  it('draws a curve from minimum sink to top speed', () => {
    const c = polarCurve(polar, 10);
    expect(c).toHaveLength(11);
    expect(c[0].v).toBe(9.5);
    expect(c[10].v).toBe(15);
  });

  it('flies faster into a headwind and slower in a tailwind', () => {
    const calm = bestGlideWithWind(polar, 0).airspeed;
    expect(bestGlideWithWind(polar, 5).airspeed).toBeGreaterThan(calm);
    expect(bestGlideWithWind(polar, -5).airspeed).toBeLessThan(calm);
    expect(calm).toBeGreaterThan(9.5);
    expect(calm).toBeLessThan(15);
  });

  it('picks the speed for the wind along a track', () => {
    const base = { ld: 1, airspeed: 1, windSpeed: 6, windFrom: 0, margin: 100 };
    const north = paramsOnTrack(polar, 0, base);
    const south = paramsOnTrack(polar, 180, base);
    expect(north.airspeed).toBeGreaterThan(south.airspeed);
    expect(north.windSpeed).toBe(6);
    expect(north.ld).toBeCloseTo(north.airspeed / sinkAt(polar, north.airspeed));
  });
});
