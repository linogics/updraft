import { describe, expect, it, vi } from 'vitest';

import { computeReach } from './reach';

vi.mock('./groundHeights', () => ({
  groundSeries: async (pts: unknown[]) => new Float32Array(pts.length)
}));

const start = { lat: 47, lon: 8 };
const fixed = { ld: 30, airspeed: 10, windSpeed: 5, windFrom: 270, margin: 150 };
const polar = { vMinSink: 8, minSink: 1, vBestGlide: 10, bestGlide: 8, vTop: 20 };
const reach = (r: { polygon: { lon: number }[] }) => r.polygon[18].lon - start.lon;

describe('computeReach', () => {
  it('flies the polar speed for the wind of each ray when a polar is given', async () => {
    const a = await computeReach(start, 2000, fixed);
    const b = await computeReach(start, 2000, fixed, polar);
    // The polar has a poorer glide than the fixed 30, so the reach shrinks.
    expect(Math.abs(reach(b))).toBeLessThan(Math.abs(reach(a)));
    expect(b.polygon).toHaveLength(72);
  });

  it('keeps the fixed numbers without a polar', async () => {
    expect(await computeReach(start, 2000, fixed, null)).toEqual(await computeReach(start, 2000, fixed));
  });
});
