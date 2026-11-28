import { describe, expect, it } from 'vitest';

import { MAX_ROUTE_POINTS } from '#lib/domain/route';

import { parseSavedPlan, routeLength, type SavedPlan } from './saved';

const plan = (): SavedPlan => ({
  id: 'a',
  name: 'Alps',
  points: [
    { lat: 47, lon: 8 },
    { lat: 47.1, lon: 8.2 }
  ],
  speed: 25,
  league: 'xcontest',
  glide: { altitude: 3000, ld: 30, airspeed: 10, windSpeed: 2, windFrom: 270, margin: 150 },
  start: { lat: 47, lon: 8 },
  note: 'n',
  date: '2026-07-01',
  createdAt: 1,
  updatedAt: 2
});

describe('parseSavedPlan', () => {
  it('accepts a valid plan and drops unknown fields', () => {
    expect(parseSavedPlan({ ...plan(), extra: 1 })).toEqual(plan());
    expect(parseSavedPlan({ ...plan(), start: null, date: '' })).toMatchObject({ start: null, date: '' });
  });

  it.each([
    ['not an object', 'x'],
    ['empty id', { ...plan(), id: '' }],
    ['bad point', { ...plan(), points: [{ lat: 91, lon: 0 }] }],
    ['point not a number', { ...plan(), points: [{ lat: '1', lon: 0 }] }],
    [
      'too many points',
      { ...plan(), points: Array.from({ length: MAX_ROUTE_POINTS + 1 }, () => ({ lat: 0, lon: 0 })) }
    ],
    ['bad start', { ...plan(), start: { lat: 0 } }],
    ['zero speed', { ...plan(), speed: 0 }],
    ['missing glide field', { ...plan(), glide: { ...plan().glide, ld: undefined } }],
    ['infinite glide field', { ...plan(), glide: { ...plan().glide, margin: Infinity } }],
    ['bad date', { ...plan(), date: '1.7.2026' }],
    ['note not a string', { ...plan(), note: 1 }],
    ['bad time', { ...plan(), updatedAt: NaN }]
  ])('rejects %s', (_, raw) => {
    expect(parseSavedPlan(raw)).toBeNull();
  });
});

describe('routeLength', () => {
  it('sums the legs', () => {
    expect(routeLength([])).toBe(0);
    expect(routeLength(plan().points)).toBeGreaterThan(10_000);
  });
});
