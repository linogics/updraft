import { describe, expect, it } from 'vitest';

import { destination } from '../geo.ts';
import type { Fix } from '../model.ts';
import { chain, circle, straight } from '../testing/tracks.ts';
import { analyzeFlight } from './analyze.ts';
import { extractTransitions } from './transitions.ts';
import { tailwind } from './wind.ts';

const flight = (fixes: Fix[]) => ({
  id: 'f',
  sourceName: 'f.igc',
  pilot: 'p',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes
});

// Wind from the west at 5 m/s blows toward east.
const WEST_5 = { east: 5, north: 0 };

describe('wind', () => {
  it('finds a known wind from circle drift', () => {
    const fixes = chain(
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 }),
      (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 150, drift: WEST_5 }),
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 })
    );
    const { wind } = analyzeFlight(flight(fixes));

    expect(wind.samples.length).toBeGreaterThanOrEqual(4);
    for (const s of wind.samples) {
      expect(s.speed).toBeCloseTo(5, 0);
      expect(Math.abs(s.direction - 270)).toBeLessThan(5);
      expect(s.quality).toBeGreaterThan(0.8);
    }

    expect(wind.average?.speed).toBeCloseTo(5, 0);
  });

  it('reports a calm day as no wind', () => {
    const fixes = chain(
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 }),
      (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 150 }),
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 })
    );
    const { wind } = analyzeFlight(flight(fixes));
    expect(wind.average?.speed).toBeLessThan(0.3);
  });

  it('builds a profile in height bands', () => {
    const fixes = chain(
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 }),
      (f) => circle(f, { radius: 45, period: 25, climb: 4, duration: 150, drift: WEST_5 }),
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 60 })
    );
    const { wind } = analyzeFlight(flight(fixes));
    expect(wind.profile.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < wind.profile.length; i++) {
      expect(wind.profile[i].alt - wind.profile[i - 1].alt).toBe(250);
    }

    const total = wind.profile.reduce((n, b) => n + b.count, 0);
    expect(total).toBe(wind.samples.length);
  });

  it('drops circles that do not fit', () => {
    // Random walk in a climb: no clean circle.
    let p = { lat: 47.5, lon: 11.1 };
    let h = 0;
    const fixes: Fix[] = [];
    for (let s = 0; s < 200; s++) {
      h += 20 + ((s * 7919) % 40);
      p = destination(p, h, 5 + ((s * 104729) % 15));
      fixes.push({ t: Date.UTC(2026, 6, 15, 10) + s * 1000, ...p, alt: 1500 + s * 2 });
    }

    const { wind } = analyzeFlight(flight(fixes));
    for (const s of wind.samples) expect(s.quality).toBeGreaterThan(0.8);
  });

  it('gives the tailwind along a glide', () => {
    const fixes = chain(
      (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 150, drift: { east: 0, north: -5 } }),
      (f) => straight(f, { headingDeg: 180, speed: 10, climb: -1, duration: 120 }),
      (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 150, drift: { east: 0, north: -5 } }),
      (f) => straight(f, { headingDeg: 0, speed: 10, climb: -1, duration: 120 }),
      (f) => circle(f, { radius: 45, period: 25, climb: 2, duration: 150, drift: { east: 0, north: -5 } })
    );
    const { wind, thermals } = analyzeFlight(flight(fixes));
    const glides = extractTransitions(fixes, thermals).filter((t) => t.kind === 'glide');
    expect(glides).toHaveLength(2);
    // Wind from the north: tailwind gliding south, headwind gliding north.
    expect(tailwind(wind.samples, fixes, glides[0])).toBeCloseTo(5, 0);
    expect(tailwind(wind.samples, fixes, glides[1])).toBeCloseTo(-5, 0);
    expect(tailwind([], fixes, glides[0])).toBeNull();
    const old = wind.samples.map((x) => ({ ...x, t: x.t - 2 * 60 * 60 * 1000 }));
    expect(tailwind(old, fixes, glides[0])).toBeNull();
  });
});
