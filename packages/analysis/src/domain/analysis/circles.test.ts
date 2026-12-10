import { describe, expect, it } from 'vitest';

import { chain, circle, straight } from '../testing/tracks.ts';
import { analyzeFlight } from './analyze.ts';
import { circles } from './circles.ts';

const flight = (fixes: ReturnType<typeof chain>) => ({
  id: 'f',
  sourceName: 'f.igc',
  pilot: 'p',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes
});

describe('circles', () => {
  it('splits a climb into one circle per full turn', () => {
    const fixes = chain(
      (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 60 }),
      (f) => circle(f, { radius: 40, period: 25, climb: 2, duration: 125 }),
      (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 60 })
    );
    const { heading, thermals } = analyzeFlight(flight(fixes));
    expect(thermals).toHaveLength(1);

    const list = circles(heading, thermals[0]);
    expect(list.length).toBeGreaterThanOrEqual(4);
    for (const c of list) {
      const secs = (fixes[c.end].t - fixes[c.start].t) / 1000;
      expect(secs).toBeGreaterThanOrEqual(23);
      expect(secs).toBeLessThanOrEqual(27);
    }

    for (let i = 1; i < list.length; i++) expect(list[i].start).toBe(list[i - 1].end);
  });

  it('works for left turns too', () => {
    const fixes = chain(
      (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 60 }),
      (f) => circle(f, { radius: 40, period: 25, climb: 2, duration: 125, direction: -1 }),
      (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 60 })
    );
    const { heading, thermals } = analyzeFlight(flight(fixes));
    expect(circles(heading, thermals[0]).length).toBeGreaterThanOrEqual(4);
  });
});
