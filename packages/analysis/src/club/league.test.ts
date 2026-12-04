import { describe, expect, it } from 'vitest';

import { straight } from '../domain/testing/tracks.ts';
import { BUILTIN_LEAGUES } from '../xc/builtinLeagues.ts';
import { solveFlight } from '../xc/solve.ts';
import { flyDays, leaderboard, pilotBadges, type ScoredFlight, scoreSharedFlight } from './league.ts';
import type { ClubStats } from './stats.ts';

const stats = (o: Partial<ClubStats> = {}): ClubStats => ({
  v: 1,
  pilot: 'P',
  date: '2026-07-15',
  site: null,
  glider: null,
  durationS: 3600,
  freeDistanceKm: 10,
  maxAltMsl: 2000,
  maxGain: 500,
  bestClimb: 1,
  bestThermalGain: 100,
  ...o
});

const scored = (key: string, owner: string, o: Partial<ClubStats> = {}, lat = 47.5): ScoredFlight => ({
  key,
  owner,
  stats: stats(o),
  takeoff: { lat, lon: 11.1 },
  takeoffAt: 0
});

const xc = (points: number, distanceKm = points) => ({ league: 'XContest', points, distanceKm, kind: 'free' });

describe('scoreSharedFlight', () => {
  it('scores with the built-in league and finds the takeoff', async () => {
    const fixes = straight(
      { t: Date.UTC(2026, 6, 15, 10), lat: 47.5, lon: 11.1, alt: 1500 },
      { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 60 }
    );
    const flight = { id: 'f', sourceName: 'a.igc', pilot: 'P', glider: null, site: 'Hill', date: '2026-07-15', fixes };

    const out = await scoreSharedFlight(flight, 'XContest');
    const rules = BUILTIN_LEAGUES.find((l) => l.id === 'XContest')!.rules;
    expect(out.stats.xc?.points).toBeCloseTo(solveFlight(fixes, 'XContest', rules)!.points);
    expect(out.stats.site).toBe('Hill');
    expect(out.takeoff.lat).toBeCloseTo(47.5, 3);
  });

  it('refuses an unknown league', async () => {
    const flight = { id: 'f', sourceName: '', pilot: '', glider: null, site: null, date: '2026-07-15', fixes: [] };
    await expect(scoreSharedFlight(flight, 'nope')).rejects.toThrow('Unknown league');
  });
});

describe('leaderboard', () => {
  it('sums the best flights of each pilot in the season and shares ranks on ties', () => {
    const flights = [
      ...[1, 2, 3, 4, 5, 6, 7].map((p) => scored(`a${p}`, 'a', { xc: xc(p) })),
      scored('b1', 'b', { xc: xc(27) }),
      scored('c1', 'c', { xc: xc(10) }),
      scored('old', 'c', { date: '2025-07-15', xc: xc(100) }),
      scored('zero', 'd', { xc: xc(0) }),
      scored('none', 'd')
    ];

    const rows = leaderboard(flights, 2026);
    expect(rows.map((r) => [r.owner, r.rank, r.points])).toEqual([
      ['a', 1, 27],
      ['b', 1, 27],
      ['c', 3, 10]
    ]);
    expect(rows[0].keys).toEqual(['a7', 'a6', 'a5', 'a4', 'a3', 'a2']);
    expect(rows[0].distanceKm).toBe(27);
  });
});

describe('flyDays', () => {
  it('groups flights of one day and takeoff, newest day first', () => {
    const days = flyDays([
      scored('a', 'x', { site: 'Hill' }),
      scored('b', 'y', { site: ' hill ' }, 47.505),
      scored('c', 'y', { site: 'Hill' }),
      scored('far', 'x', { site: 'Far' }, 47.7),
      scored('next', 'x', { date: '2026-07-16', site: null }),
      scored('nodate', 'x', { date: '' })
    ]);

    expect(days.map((d) => [d.date, d.site, d.keys])).toEqual([
      ['2026-07-16', '', ['next']],
      ['2026-07-15', 'Hill', ['a', 'b', 'c']],
      ['2026-07-15', 'Far', ['far']]
    ]);
    expect(days.map((d) => d.pilotCount)).toEqual([1, 2, 1]);
    expect(days[1].lat).toBe(47.5);
  });

  it('orders days of the same date and size by the key of their first flight', () => {
    const days = flyDays([
      { ...scored('z', 'x', {}, 47.9), takeoffAt: 1 },
      { ...scored('m', 'x', {}, 47.1), takeoffAt: 2 },
      { ...scored('a', 'x', {}, 47.5), takeoffAt: 3 }
    ]);

    expect(days.map((d) => d.keys)).toEqual([['a'], ['m'], ['z']]);
  });
});

describe('pilotBadges', () => {
  it('lists the reached tiers with the flight that set them', () => {
    const badges = pilotBadges([
      scored('a', 'x', { date: '2026-07-01', site: 'Hill', maxAltMsl: 2100 }),
      scored('b', 'x', { date: '2026-07-02', site: 'Peak', maxAltMsl: 2600 })
    ]);

    expect(badges.find((b) => b.id === 'max-altitude')).toEqual({
      id: 'max-altitude',
      tier: 'gold',
      value: 2600,
      key: 'b'
    });
    expect(badges.find((b) => b.id === 'sites')).toMatchObject({ tier: 'bronze', value: 2 });
    expect(badges.find((b) => b.id === 'flights')).toBeUndefined();
  });
});
