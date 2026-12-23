import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import type { SavedPlan } from '#lib/plan/saved';

import { parseRoute, routeData, routeName } from './routes';

const plan: SavedPlan = {
  id: 'p1',
  name: 'Ridge',
  points: [
    { lat: 46.5, lon: 8.1, name: 'Start', radius: 1000, type: 'sss' },
    { lat: 46.6, lon: 8.2, walk: true }
  ],
  task: { sss: { type: 'race', direction: 'exit', gates: ['12:00:00'] }, goal: { type: 'line', deadline: null } },
  speed: 32,
  league: 'XContest',
  glide: { altitude: 2000, ld: 9, airspeed: 38, windSpeed: 0, windFrom: 0, margin: 200 },
  start: { lat: 46.5, lon: 8.1 },
  note: 'private',
  date: '2026-07-01',
  createdAt: 1,
  updatedAt: 2
};
const shared = { points: plan.points, task: plan.task, speed: 32, league: 'XContest' };

describe('routeData', () => {
  it('takes the route and leaves the private fields out', () => {
    expect(routeData(plan)).toEqual(shared);
  });

  it('cuts a name to 100 characters and never splits one', () => {
    expect(routeName('  Ridge ')).toBe('Ridge');
    expect(routeName('a'.repeat(120))).toHaveLength(100);
    expect(routeName('🪂'.repeat(120))).toBe('🪂'.repeat(100));
  });
});

describe('parseRoute', () => {
  it('reads shared data and drops unknown and private fields', () => {
    expect(parseRoute({ ...shared, note: 'x', start: { lat: 1, lon: 1 } })).toEqual(shared);
    expect(parseRoute({ ...shared, task: undefined })?.task).toEqual(DEFAULT_TASK);
  });

  it.each([
    null,
    'text',
    {},
    { ...shared, points: [] },
    { ...shared, points: [{ lat: 91, lon: 0 }] },
    { ...shared, points: Array.from({ length: 101 }, () => ({ lat: 0, lon: 0 })) },
    { ...shared, speed: 0 },
    { ...shared, league: 7 },
    { ...shared, task: { goal: { type: 'x' } } }
  ])('refuses broken data %#', (data) => {
    expect(parseRoute(data)).toBeNull();
  });
});

describe('a route name of another pilot', () => {
  it('holds no half of a character', () => {
    expect(routeName('Ridge \ud800')).toBe('Ridge');
    expect(routeName('a\udc00 \u{1F600}')).toBe('a \u{1F600}');
  });
});
