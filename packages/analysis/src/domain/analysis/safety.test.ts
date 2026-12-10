import { describe, expect, it } from 'vitest';

import type { Fix, FlightWind, Thermal } from '../model.ts';
import { safetyMargins } from './safety.ts';

const T0 = Date.UTC(2026, 6, 15, 10);
const fixes: Fix[] = Array.from({ length: 1200 }, (_, s) => ({ t: T0 + s * 1000, lat: 47, lon: 11, alt: 1000 }));
const NO_WIND: FlightWind = { samples: [], profile: [], average: null };

const thermal = (start: number, end: number, gain: number): Thermal => ({
  start,
  end,
  duration: end - start,
  entryAlt: 1000,
  exitAlt: 1000 + gain,
  gain,
  avgClimb: gain / (end - start),
  maxClimb: 3,
  centerLat: 47,
  centerLon: 11
});

describe('safetyMargins', () => {
  it('finds the lowest point away from takeoff and landing', () => {
    const agl = fixes.map((_, i) => (i < 60 || i > 1150 ? 5 : i === 600 ? 80 : 500));
    const s = safetyMargins(fixes, agl, [], NO_WIND);
    expect(s.lowest).toEqual({ agl: 80, t: fixes[600].t });
  });

  it('lists low saves', () => {
    const agl = fixes.map((_, i) => (i === 400 ? 200 : i === 800 ? 250 : 600));
    const s = safetyMargins(fixes, agl, [thermal(400, 600, 500), thermal(800, 900, 100)], NO_WIND);
    expect(s.lowSaves).toEqual([{ t: fixes[400].t, startAgl: 200, gain: 500 }]);
  });

  it('reports the strongest wind', () => {
    const wind: FlightWind = {
      samples: [
        { t: T0, alt: 1000, speed: 3, direction: 270, quality: 0.9 },
        { t: T0 + 1000, alt: 1500, speed: 7, direction: 250, quality: 0.9 }
      ],
      profile: [],
      average: null
    };
    expect(
      safetyMargins(
        fixes,
        fixes.map(() => 500),
        [],
        wind
      ).strongestWind
    ).toEqual({
      speed: 7,
      direction: 250,
      t: T0 + 1000
    });
  });

  it('counts time low over a slope that faces downwind', () => {
    const wind: FlightWind = {
      samples: [{ t: T0 + 600_000, alt: 1000, speed: 5, direction: 270, quality: 0.9 }],
      profile: [],
      average: null
    };
    const agl = fixes.map((_, i) => (i >= 300 && i < 400 ? 150 : 600));
    // West wind blows east: an east-facing slope is in the lee.
    const lee = safetyMargins(fixes, agl, [], wind, () => ({ slope: 25, aspect: 90 }));
    expect(lee.leeTime).toBe(100);
    const windward = safetyMargins(fixes, agl, [], wind, () => ({ slope: 25, aspect: 270 }));
    expect(windward.leeTime).toBe(0);
    const flat = safetyMargins(fixes, agl, [], wind, () => ({ slope: 5, aspect: 90 }));
    expect(flat.leeTime).toBe(0);
    expect(safetyMargins(fixes, agl, [], NO_WIND, () => ({ slope: 25, aspect: 90 })).leeTime).toBeNull();
    expect(safetyMargins(fixes, agl, [], wind).leeTime).toBeNull();

    // A recording gap of 5 minutes counts as 10 s at most.
    const gap = fixes.map((f, i) => (i >= 350 ? { ...f, t: f.t + 300_000 } : f));
    expect(safetyMargins(gap, agl, [], wind, () => ({ slope: 25, aspect: 90 })).leeTime).toBe(109);
  });
});
