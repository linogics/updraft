import { describe, expect, it, vi } from 'vitest';

import type { Flight } from '../domain/model.ts';
import { chain, circle, straight } from '../domain/testing/tracks.ts';
import type { XcScore } from '../xc/types.ts';
import { computeClubStats } from './stats.ts';

const { scoreFlight } = vi.hoisted(() => ({ scoreFlight: vi.fn() }));

const fixes = chain(
  (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 120 }),
  (f) => circle(f, { radius: 40, period: 25, climb: 2, duration: 150 }),
  (f) => straight(f, { headingDeg: 90, speed: 10, climb: -1, duration: 120 })
);
const flight: Flight = {
  id: 'f',
  sourceName: 'x.igc',
  pilot: 'Pia',
  glider: 'G',
  site: 'Hill',
  date: '2026-07-15',
  fixes
};

const score = (turnpoints: XcScore['turnpoints']): XcScore => ({
  league: 'XContest',
  type: 'free',
  distance: 3000,
  multiplier: 1,
  points: 3,
  turnpoints
});
const at = (i: number) => ({ lat: fixes[i].lat, lon: fixes[i].lon });

describe('computeClubStats', () => {
  it('reads the figures from the analysis', async () => {
    const s = await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: null });

    expect(s).toMatchObject({ pilot: 'Pia', site: 'Hill', glider: 'G', durationS: 390 });
    expect(s.bestClimb).toBeGreaterThan(1.5);
    expect(s.bestThermalGain).toBeGreaterThan(250);
    expect(s.maxGain).toBe(Math.max(...fixes.map((f) => f.alt)) - fixes[0].alt);
    expect(s.maxAgl).toBeUndefined();
    expect(s.xc).toBeUndefined();
  });

  it('uses the furthest point from takeoff without a score and the scored distance when larger', async () => {
    const plain = await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: null });
    const scored = await computeClubStats(flight, {
      league: 'XContest',
      score: scoreFlight,
      xc: score([at(0), at(fixes.length - 1)])
    });

    expect(plain.freeDistanceKm).toBeGreaterThan(2);
    expect(plain.freeDistanceKm).toBeLessThan(3);
    expect(scored.freeDistanceKm).toBe(3);
  });

  it('scores free distance separately when a triangle wins', async () => {
    const triangle: XcScore = { ...score([at(0), at(100), at(fixes.length - 1), at(0)]), type: 'fai', distance: 9000 };
    scoreFlight.mockResolvedValueOnce({ ...score([]), distance: 5000 });
    const s = await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: triangle });

    expect(scoreFlight).toHaveBeenCalledWith(fixes, 'XContest', true);
    expect(s.freeDistanceKm).toBe(5);
    expect(s.xc).toMatchObject({ kind: 'fai', distanceKm: 9 });
    scoreFlight.mockClear();
    await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: score([at(0)]) });
    expect(scoreFlight).not.toHaveBeenCalled();
  });

  it('adds the XC result with a speed from the route times', async () => {
    const s = await computeClubStats(flight, {
      league: 'XContest',
      score: scoreFlight,
      xc: score([at(0), at(fixes.length - 1)])
    });

    expect(s.xc).toEqual({ league: 'XContest', points: 3, distanceKm: 3, kind: 'free', speedKmh: 3 / (390 / 3600) });
  });

  it('gives a closed route no speed', async () => {
    const s = await computeClubStats(flight, {
      league: 'XContest',
      score: scoreFlight,
      xc: score([at(0), at(100), at(0)])
    });

    expect(s.xc?.speedKmh).toBeUndefined();
  });

  it('measures AGL against the ground series', async () => {
    const ground = fixes.map((f) => f.alt - 700);
    const s = await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: null, ground });

    expect(s.maxAgl).toBe(700);
    expect(
      (await computeClubStats(flight, { league: 'XContest', score: scoreFlight, xc: null, ground: [1] })).maxAgl
    ).toBeUndefined();
  });
});
